import { useEffect, useRef } from 'react';
import APlayer from 'aplayer';
import { mountWaveformProgress } from '../modules/waveformProgress';
import {
  MUSIC_RHYTHM_CALIBRATIONS,
  musicRhythm,
  type MusicRhythmCalibration,
} from '../modules/musicRhythm';

interface Song {
  name: string;
  artist: string;
  url: string;
  cover: string;
  rhythmCalibration: MusicRhythmCalibration;
}

const assetUrl = (path: string) =>
  `${import.meta.env.BASE_URL}${encodeURI(path)}`;

const songs: Song[] = [
  {
    name: 'Zephyra/Zephyrus',
    artist: 'HydraDubz x mellodeez.',
    url: assetUrl('songs/HydraDubz x mellodeez - Zephyra-Zephyrus.m4a'),
    cover: assetUrl('songs/HydraDubz x mellodeez - Zephyra-Zephyrus.jpg'),
    rhythmCalibration: MUSIC_RHYTHM_CALIBRATIONS.mia,
  },
  {
    name: '53 - jonathan anthem',
    artist: 'poleax',
    url: assetUrl('songs/poleax - 53 - jonathan anthem.m4a'),
    cover: assetUrl('songs/poleax - 53 - jonathan anthem.jpg'),
    rhythmCalibration: MUSIC_RHYTHM_CALIBRATIONS.mia,
  },
  {
    name: 'How to practice opening your eyes underwater',
    artist: 'slowly, slowly',
    url: assetUrl('songs/How to practice opening your eyes underwater.mp3'),
    cover: assetUrl('songs/How to practice opening your eyes underwater.jpg'),
    rhythmCalibration: MUSIC_RHYTHM_CALIBRATIONS.mia,
  },
  {
    name: 'soul seeking, searching',
    artist: 'raiwinnn',
    url: assetUrl('songs/soul seeking, searching.mp3'),
    cover: assetUrl('songs/soul seeking, searching.jpg'),
    rhythmCalibration: MUSIC_RHYTHM_CALIBRATIONS.mia,
  },
  {
    name: 'MIA',
    artist: 'raiwinnn',
    url: assetUrl('songs/raiwinnn - MIA.mp3'),
    cover: assetUrl('songs/raiwinnn - MIA.jpg'),
    rhythmCalibration: MUSIC_RHYTHM_CALIBRATIONS.mia,
  },
  {
    name: 'iN_mY_BED',
    artist: 'vulx',
    url: assetUrl('songs/vulx - iN_mY_BED.mp3'),
    cover: assetUrl('songs/vulx - iN_mY_BED.jpg'),
    rhythmCalibration: MUSIC_RHYTHM_CALIBRATIONS.inMyBed,
  },
  {
    name: 'because it hurts to lose',
    artist: 'grape milk',
    url: assetUrl('songs/grape milk - because it hurts to lose.mp3'),
    cover: assetUrl('songs/grape milk - because it hurts to lose.jpg'),
    rhythmCalibration: MUSIC_RHYTHM_CALIBRATIONS.becauseItHurtsToLose,
  },
  {
    name: 'DEFINITIVAMENTE AFIADO',
    artist: 'ALIEN Z',
    url: assetUrl('songs/ALIEN Z - DEFINITIVAMENTE AFIADO.mp3'),
    cover: assetUrl('songs/ALIEN Z - DEFINITIVAMENTE AFIADO.png'),
    rhythmCalibration: MUSIC_RHYTHM_CALIBRATIONS.mia,
  },
  {
    name: 'Rinse and Repeat (O-Prime Delta Remix)',
    artist: 'CyanBlue, O-Prime Delta',
    url: assetUrl('songs/CyanBlue, O-Prime Delta - Rinse and Repeat (O-Prime Delta Remix).mp3'),
    cover: assetUrl('songs/CyanBlue, O-Prime Delta - Rinse and Repeat (O-Prime Delta Remix).jpg'),
    rhythmCalibration: MUSIC_RHYTHM_CALIBRATIONS.mia,
  },
];

export default function MusicPlayer() {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const ap = new APlayer({
      container,
      listFolded: true,
      autoplay: false,
      loop: 'all',
      order: 'list',
      theme: '#282828',
      audio: songs,
    });

    const audio = ap.audio;
    musicRhythm.connect(audio, songs[0].rhythmCalibration);
    const removeWaveform = mountWaveformProgress(
      container,
      audio,
      seconds => ap.seek(seconds),
      () => ap.toggle(),
    );

    let disposed = false;
    ap.on('listswitch', ({ index }) => {
      if (!disposed) musicRhythm.connect(audio, songs[index].rhythmCalibration);
    });

    // Browsers block audible autoplay until the first user interaction.
    // Start playback on that first click/key press, then remove the listeners
    // so later clicks can still pause or control the player normally.
    let interactionHandled = false;
    const removeInteractionListeners = () => {
      window.removeEventListener('click', startAfterInteraction);
      window.removeEventListener('keydown', startAfterInteraction);
    };
    const startAfterInteraction = () => {
      if (interactionHandled) return;
      interactionHandled = true;
      // APlayer.play() handles the native play() promise internally and does
      // not return it. Chaining .then() here therefore throws on interaction.
      ap.play();
    };
    window.addEventListener('click', startAfterInteraction);
    window.addEventListener('keydown', startAfterInteraction);

    const onPlay = () => {
      musicRhythm.setPlaying(true);
      removeInteractionListeners();
    };
    const onStop = () => musicRhythm.setPlaying(false);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onStop);
    audio.addEventListener('ended', onStop);

    return () => {
      disposed = true;
      removeInteractionListeners();
      removeWaveform();
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onStop);
      audio.removeEventListener('ended', onStop);
      musicRhythm.disconnect(audio);
      // destroy() clears src. Ignore the resulting error so the discarded
      // player cannot schedule a track skip against the shared container.
      audio.addEventListener('error', event => event.stopImmediatePropagation(), { capture: true });
      ap.destroy();
    };
  }, []);

  return (
    <div className="music-player-post">
      <div className="music-player">
        <div ref={containerRef} id="aplayer"></div>
      </div>
    </div>
  );
}
