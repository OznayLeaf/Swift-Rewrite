import type { StreamSource, SubtitleTrack } from '../../data/models';
import type { PlayerTracks } from '../../player/adapter.types';
import { RATE_STEPS, rateLabel } from '../../player/playback';
import { audioRows, captionRows, muxedAudioRows, sourceAudioRows, type QualityStep } from '../../player/ranking';
import { PickerMenu } from '../../ui/PickerMenu';
import { Sheet } from '../../ui/Sheet';
import type { Option } from '../../settings/settingsData';

/**
 * The player's lists (17.11, 26.3, F43): Subtitles, Audio language, Quality
 * and speed. They are the app's centred pop-up window (`Sheet`'s float
 * variant), the same card every other window uses, over the picture.
 */

export type PlayerMenuKind = 'subtitles' | 'audio' | 'quality' | 'speed';

export interface PlayerMenusProps {
    kind: PlayerMenuKind | null;
    onClose(): void;
    subtitles: readonly SubtitleTrack[];
    tracks: PlayerTracks;
    /** Ranked sources, for providers that encode language per source. */
    sources?: readonly StreamSource[];
    steps: readonly QualityStep[];
    rank: number;
    rate: number;
    captionId: string | null;
    audioId: string | null;
    onCaption(url: string | null): void;
    onAudio(id: string): void;
    onQuality(cap: number | null): void;
    onSource(rank: number): void;
    onRate(rate: number): void;
    /** Room for the list under its title, from the window height. */
    listMax: number;
}

const TITLES: Record<PlayerMenuKind, string> = {
    subtitles: 'Subtitles',
    audio: 'Audio language',
    quality: 'Quality',
    speed: 'Playback speed',
};

function effectiveAudioRows(tracks: PlayerTracks, sources?: readonly StreamSource[], rank?: number) {
    const manifest = audioRows(tracks.audio);
    if (manifest.length > 0) return manifest;
    // Muxed multi-audio TS (PMT-verified languages on the current source):
    // rows are that file's own tracks, selected via the TS filter preference.
    const current = rank !== undefined ? sources?.[rank] : undefined;
    const muxed = current ? muxedAudioRows(current) : [];
    if (muxed.length > 0) return muxed;
    const rows = sources ? sourceAudioRows(sources) : [];
    // Nothing declares an audio language: say so rather than invent one (P3).
    return rows.length > 0 ? rows : [{ id: 'unknown', label: 'Unknown', language: '' }];
}

function buildOptions(
    kind: PlayerMenuKind,
    subtitles: readonly SubtitleTrack[],
    tracks: PlayerTracks,
    steps: readonly QualityStep[],
    sources?: readonly StreamSource[],
    rank?: number,
): Option[] {
    if (kind === 'quality') return steps.map((step) => ({ value: step.label, label: step.label }));
    if (kind === 'audio')
        return effectiveAudioRows(tracks, sources, rank).map((row) => ({ value: row.id, label: row.label }));
    if (kind === 'speed') return RATE_STEPS.map((step) => ({ value: String(step), label: rateLabel(step) }));
    return captionRows(subtitles).map((row) => ({ value: row.id ?? '', label: row.label }));
}

function selectedIndex(
    kind: PlayerMenuKind,
    subtitles: readonly SubtitleTrack[],
    tracks: PlayerTracks,
    steps: readonly QualityStep[],
    rank: number,
    rate: number,
    captionId: string | null,
    audioId: string | null,
    sources?: readonly StreamSource[],
): number {
    if (kind === 'quality') {
        const found = steps.findIndex((step) => step.sourceIndex === rank);
        return found >= 0 ? found : 0;
    }
    if (kind === 'audio') {
        const found = effectiveAudioRows(tracks, sources, rank).findIndex((row) => row.id === audioId);
        return found >= 0 ? found : 0;
    }
    if (kind === 'speed') {
        const found = RATE_STEPS.indexOf(rate as (typeof RATE_STEPS)[number]);
        return found >= 0 ? found : RATE_STEPS.indexOf(1);
    }
    const found = captionRows(subtitles).findIndex((row) => row.id === captionId);
    return found >= 0 ? found : 0;
}

export function PlayerMenus({
    kind,
    onClose,
    subtitles,
    tracks,
    sources,
    steps,
    rank,
    rate,
    captionId,
    audioId,
    onCaption,
    onAudio,
    onQuality,
    onSource,
    onRate,
    listMax,
}: PlayerMenusProps) {
    if (!kind) return null;

    const options = buildOptions(kind, subtitles, tracks, steps, sources, rank);
    const selected = selectedIndex(kind, subtitles, tracks, steps, rank, rate, captionId, audioId, sources);

    const pick = (index: number) => {
        if (kind === 'quality') {
            const step = steps[index];
            if (step?.cap !== null && step?.cap !== undefined) onQuality(step.cap);
            else if (step?.sourceIndex !== null && step?.sourceIndex !== undefined) {
                // A source step is a height pick too: loading the master in
                // Auto lets the bandwidth estimator settle on 720p through
                // the tablet tunnel, so the user's 1080p choice never
                // actually played at 1080p (measured 2026-12-21). Cap the
                // rendition at the source's verified tallest height; the
                // stored cap survives the load into the new hls session.
                const picked = sources?.[step.sourceIndex];
                onQuality(picked?.heights[0] ? picked.heights[0] : null);
                onSource(step.sourceIndex);
            } else onQuality(null);
        } else if (kind === 'audio') {
            const row = effectiveAudioRows(tracks, sources, rank)[index];
            // `Unknown` names no track: picking it must not send an empty id.
            if (row && row.id !== 'unknown') onAudio(row.id);
        } else if (kind === 'speed') {
            const step = RATE_STEPS[index];
            if (step !== undefined) onRate(step);
        } else {
            const row = captionRows(subtitles)[index];
            if (row) onCaption(row.id);
        }
        onClose();
    };

    return (
        <Sheet
            open
            onClose={onClose}
            title={TITLES[kind]}
            variant="float"
            maxHeight={Math.max(240, listMax + 64)}
            panelTestID="player-menu-panel"
            testID="player-menu"
        >
            <PickerMenu
                options={options}
                selected={selected}
                hint=""
                onPick={pick}
                maxHeight={listMax}
                testID={`player-${kind}-list`}
            />
        </Sheet>
    );
}
