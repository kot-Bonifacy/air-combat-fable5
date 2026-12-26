import { Audio, AudioListener, AudioLoader, Object3D, PerspectiveCamera, PositionalAudio, Vector3 } from 'three';
import type { PlaneType } from '@air-combat/shared';
import { HitSpacing } from './hit-spacing';
import { gearLockSamples, gearMotorSamples, rollingSamples, touchdownSamples } from './landing-sounds';
import { EngineVoice, GunVoice, LandingVoice, WindVoice } from './voices';

// Faza 21 — dźwięk. Web Audio przez klasy Three.js (AudioListener na kamerze → 3D pozycyjne
// automatycznie z grafu sceny; PositionalAudio na meshu wroga panuje/tłumi się z odległością).
// Sample dobrane do KONKRETNYCH modeli (życzenie usera): silnik Merlin → Spitfire, Daimler-Benz
// DB 601 → Bf 109, gwiazdowiec (idle P-47 R-2800, rodzina jak Sakae) → Zero; broń 7,7 mm vs
// działko 20 mm. Dźwięki informacyjne (świst IAS, buffet
// przeciągnięcia) syntetyzowane proceduralnie — patrz `voices.ts`. Atrybucje w assets/LICENSES.md.
//
// Master volume + mute przez wbudowane `listener.setMasterVolume` (skaluje cały graf), zapamiętane
// w localStorage. AudioContext startuje wstrzymany (polityka autoplay) — `unlock()` wznawia go przy
// pierwszym geście użytkownika (klik w lobby). Przed odblokowaniem `ready=false` i pętle audio milczą.

/** Nazwy buforów jednostrzałowych/pętli ładowanych z /audio/*.ogg (publicDir → assets/audio). */
const SFX_FILES = {
  'engine-spitfire': 'engine-spitfire.ogg',
  'engine-bf109': 'engine-bf109.ogg',
  'engine-zero': 'engine-zero.ogg',
  'guns-mg': 'guns-mg.ogg',
  cannon: 'cannon.ogg',
  explosion: 'explosion.ogg',
  'hit-bullet-0': 'hit-bullet-0.ogg',
  'hit-bullet-1': 'hit-bullet-1.ogg',
  'hit-bullet-2': 'hit-bullet-2.ogg',
  'hit-bullet-3': 'hit-bullet-3.ogg',
  'hit-shell-0': 'hit-shell-0.ogg',
  'hit-shell-1': 'hit-shell-1.ogg',
} as const;
/** Nagrania uderzeń w blachę (karabin) i wybuchu w konstrukcji (20 mm); kilka wersji, żeby seria nie brzmiała jak zacięta płyta. */
const BULLET_HITS = ['hit-bullet-0', 'hit-bullet-1', 'hit-bullet-2', 'hit-bullet-3'] as const;
const SHELL_HITS = ['hit-shell-0', 'hit-shell-1'] as const;
/** Dźwięki lądowania liczone przy starcie, bez pliku. */
const SFX_SYNTHS = {
  touchdown: touchdownSamples,
  'gear-lock': gearLockSamples,
  'gear-motor': gearMotorSamples,
  rolling: rollingSamples,
} as const;
export type SfxName = keyof typeof SFX_FILES | keyof typeof SFX_SYNTHS;

const VOLUME_KEY = 'air-combat:audio-volume';
const MUTE_KEY = 'air-combat:audio-muted';
const DEFAULT_VOLUME = 0.7;

const BULLET_HIT_GAIN = 0.8;
const SHELL_HIT_GAIN = 1;

/** Liczba pozycyjnych źródeł jednostrzałowych w puli (eksplozje, działko wrogów, ricochet). */
const ONESHOT_POOL = 16;

interface OneShot {
  holder: Object3D;
  audio: PositionalAudio;
}

export class AudioManager {
  readonly listener: AudioListener;
  private readonly loader = new AudioLoader();
  private readonly buffers = new Map<SfxName, AudioBuffer>();
  private readonly scene: Object3D;
  private readonly pool: OneShot[] = [];
  private poolNext = 0;
  private readonly bulletHits = new HitSpacing(0.03, 0.05);
  private lastHit: SfxName | null = null;
  private readonly shellHits = new HitSpacing(0.07, 0.15);
  /** Bufor szumu (2 s) współdzielony przez syntezę świstu/buffetu — generowany raz. */
  private noise: AudioBuffer | null = null;

  private loaded = false;
  private unlocked = false;
  private volume = DEFAULT_VOLUME;
  private muted = false;

  constructor(camera: PerspectiveCamera, scene: Object3D) {
    this.listener = new AudioListener();
    camera.add(this.listener);
    this.scene = scene;
    this.readSettings();
    this.applyMaster();
  }

  /** Załaduj wszystkie sample (≈260 KB łącznie). Wywoływać raz przy starcie — niezależnie od unlock. */
  async load(base = '/audio/'): Promise<void> {
    if (this.loaded) return;
    const entries = Object.entries(SFX_FILES) as [SfxName, string][];
    await Promise.all(
      entries.map(
        (entry) =>
          new Promise<void>((resolve) => {
            this.loader.load(
              base + entry[1],
              (buf) => {
                this.buffers.set(entry[0], buf);
                resolve();
              },
              undefined,
              () => resolve(), // brak sampla nie może wywrócić gry — po prostu cisza tej kategorii
            );
          }),
      ),
    );
    const ctx = this.listener.context;
    this.noise = makeNoiseBuffer(ctx, 2);
    for (const [name, synth] of Object.entries(SFX_SYNTHS) as [SfxName, (typeof SFX_SYNTHS)['rolling']][]) {
      const samples = synth(ctx.sampleRate);
      const buf = ctx.createBuffer(1, samples.length, ctx.sampleRate);
      buf.copyToChannel(samples, 0);
      this.buffers.set(name, buf);
    }
    this.loaded = true;
  }

  /** Wznawia AudioContext przy pierwszym geście (autoplay policy). Idempotentne. */
  unlock(): void {
    if (this.unlocked) return;
    const ctx = this.listener.context;
    if (ctx.state === 'suspended') void ctx.resume();
    this.unlocked = true;
  }

  /** Gotowy do odtwarzania dopiero po załadowaniu sampli I odblokowaniu kontekstu. */
  get ready(): boolean {
    return this.loaded && this.unlocked;
  }

  get context(): AudioContext {
    return this.listener.context;
  }

  buffer(name: SfxName): AudioBuffer | undefined {
    return this.buffers.get(name);
  }

  get noiseBuffer(): AudioBuffer | null {
    return this.noise;
  }

  // --- ustawienia głośności (master + mute, localStorage) ---

  private readSettings(): void {
    try {
      const v = localStorage.getItem(VOLUME_KEY);
      if (v !== null) this.volume = clamp01(parseFloat(v));
      this.muted = localStorage.getItem(MUTE_KEY) === '1';
    } catch {
      /* localStorage niedostępny (tryb prywatny) — domyślne ustawienia */
    }
  }

  private applyMaster(): void {
    this.listener.setMasterVolume(this.muted ? 0 : this.volume);
  }

  setVolume(v: number): void {
    this.volume = clamp01(v);
    if (this.volume > 0) this.muted = false;
    this.applyMaster();
    this.persist();
  }

  toggleMute(): void {
    this.muted = !this.muted;
    this.applyMaster();
    this.persist();
  }

  get isMuted(): boolean {
    return this.muted;
  }
  get masterVolume(): number {
    return this.volume;
  }

  private persist(): void {
    try {
      localStorage.setItem(VOLUME_KEY, this.volume.toFixed(2));
      localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0');
    } catch {
      /* tryb prywatny — pomiń zapis */
    }
  }

  // --- jednostrzały ---

  /** Pozycyjny jednostrzał (eksplozja, działko wroga) z puli — bez alokacji w hot-path. */
  playAt(name: SfxName, pos: Vector3, volume = 1, rate = 1): void {
    if (!this.ready) return;
    const buf = this.buffers.get(name);
    if (!buf) return;
    const slot = this.acquire();
    slot.holder.position.copy(pos);
    slot.holder.updateMatrixWorld();
    const a = slot.audio;
    if (a.isPlaying) a.stop();
    a.setBuffer(buf);
    a.setVolume(volume);
    a.setPlaybackRate(rate);
    a.play();
  }

  /** Trafienie we WŁASNY samolot z karabinu albo działka. */
  hitTaken(cannon: boolean): void {
    if (!this.ready) return;
    const delayS = (cannon ? this.shellHits : this.bulletHits).delay(this.context.currentTime);
    if (delayS === null) return;
    const fresh = (cannon ? SHELL_HITS : BULLET_HITS).filter((n) => n !== this.lastHit);
    const name = (this.lastHit = fresh[Math.floor(Math.random() * fresh.length)]!);
    const gain = (cannon ? SHELL_HIT_GAIN : BULLET_HIT_GAIN) * (0.75 + 0.25 * Math.random());
    this.play(name, gain, 0.88 + 0.24 * Math.random(), delayS);
  }

  /** Nie-pozycyjny jednostrzał (własny samolot) — zawsze w centrum. */
  play(name: SfxName, volume = 1, rate = 1, delayS = 0): void {
    if (!this.ready) return;
    const buf = this.buffers.get(name);
    if (!buf) return;
    const a = new Audio(this.listener);
    a.setBuffer(buf);
    a.setVolume(volume);
    a.setPlaybackRate(rate);
    a.onEnded = () => a.disconnect(); // zwolnij węzły po zakończeniu (jednorazówka nie jest reużywana)
    a.play(delayS);
  }

  private acquire(): OneShot {
    if (this.pool.length < ONESHOT_POOL) {
      const holder = new Object3D();
      const audio = new PositionalAudio(this.listener);
      audio.setRefDistance(80);
      audio.setRolloffFactor(0.9);
      audio.setDistanceModel('exponential');
      holder.add(audio);
      this.scene.add(holder);
      const slot = { holder, audio };
      this.pool.push(slot);
      return slot;
    }
    const slot = this.pool[this.poolNext]!;
    this.poolNext = (this.poolNext + 1) % ONESHOT_POOL;
    return slot;
  }

  // --- synteza proceduralna (klik UI) ---

  /** Delikatny klik interfejsu (przyciski lobby). */
  uiClick(): void {
    this.blip(420, 0.04, 0.08, 'triangle');
  }

  private blip(freq: number, durS: number, gain: number, type: OscillatorType = 'sine'): void {
    if (!this.ready) return;
    const ctx = this.listener.context;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    const t = ctx.currentTime;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + durS);
    osc.connect(g);
    g.connect(this.listener.getInput());
    osc.start(t);
    osc.stop(t + durS + 0.02);
  }

  // --- fabryki głosów ciągłych ---

  /** Pętla silnika danego samolotu. `local=true` (brak `host`) → niepozycyjna (centralna, najważniejszy
   *  dźwięk); obcy → pozycyjna, podpięta do `host` (mesh). */
  createEngine(plane: PlaneType, _local: boolean, host?: Object3D): EngineVoice {
    const buf = this.buffers.get(`engine-${plane}` as SfxName);
    return new EngineVoice(this, buf, plane, host);
  }

  /** Pętla broni danego samolotu (grzechot 7,7 mm); Bf 109 dokłada dudnienie działka 20 mm. */
  createGun(plane: PlaneType, local: boolean, host?: Object3D): GunVoice {
    return new GunVoice(this, this.buffers.get('guns-mg'), plane, local, host);
  }

  /** Podwozie i koła (docs/lotnisko.md, N3); obcy pozycyjnie, podpięte do `host`. */
  createLanding(host?: Object3D): LandingVoice {
    return new LandingVoice(this, host);
  }

  /** Świst opływającego powietrza + buffet przeciągnięcia (tylko własny samolot, niepozycyjne). */
  createWind(): WindVoice {
    return new WindVoice(this);
  }
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}

/** Biały szum w buforze mono — baza filtrowanego świstu/buffetu (zapętlany). */
function makeNoiseBuffer(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}
