import { FIXED_DT_S, planeConfigOf, type InputFrame, type PilotCommand, type PlaneState, type PlaneType, type SnapshotEntitySource } from '@air-combat/shared';
import {
  createPilotCommand,
  landingCommand,
  placeOnApproach,
  placeOnRunway,
  takeoffCommand,
} from '../../shared/src/testing/landing-probe';
import { GameRoom, type RoomMember } from './game-room';

// Lądowanie w pełnym GameRoom (docs/lotnisko.md, N2): ten sam prosty pilot co w sondzie z N1, tylko steruje przez
// inputy gracza. Pomocnik testów i sond.

export const silentMember: RoomMember = { sendControl() {}, sendSnapshotBytes() {} };

/** Człowiek w pokoju prowadzony przez prostego pilota. */
export class RoomPilot {
  readonly id: number;
  readonly command: PilotCommand = createPilotCommand();
  fire = false;
  private sequence = 0;

  constructor(
    readonly room: GameRoom,
    type: PlaneType,
    readonly token = 'pilot',
  ) {
    this.id = room.addPlayer(token, token, silentMember);
    room.selectPlane(this.id, type);
  }

  get entity(): SnapshotEntitySource {
    const entity = this.room.snapshotEntities().find((e) => e.id === this.id);
    if (!entity) throw new Error('brak samolotu pilota');
    return entity;
  }

  get state(): PlaneState {
    return this.entity.state;
  }

  placeOnApproach(): void {
    this.clearInertia();
    placeOnApproach(this.state, this.room.map);
  }

  /** Ustawia stojący samolot na pasie; steruj potem `stand`. */
  park(alongM = 0): void {
    this.clearInertia();
    placeOnRunway(this.state, planeConfigOf(this.entity.planeType), this.room.map, alongM);
    this.stand();
  }

  stand(): void {
    Object.assign(this.command, createPilotCommand(), { gear: true });
  }

  land(): void {
    landingCommand(this.state, planeConfigOf(this.entity.planeType), this.room.map, this.command);
  }

  takeOff(): void {
    takeoffCommand(this.state, this.room.map, this.command);
  }

  /** Wysyła bieżącą komendę jako kolejny input. */
  send(): void {
    const frame: InputFrame = { ...this.command, sequence: ++this.sequence, ackServerTick: this.room.tick, fire: this.fire };
    this.room.applyInput(this.id, frame);
  }

  /** Tyle ticków: ustaw stery, wyślij, krok pokoju. Przerywa, gdy `until` zwróci true, i mówi, czy tak się stało. */
  fly(seconds: number, steer: () => void, until: () => boolean = () => false): boolean {
    for (let t = 0; t < Math.round(seconds / FIXED_DT_S); t++) {
      steer();
      this.send();
      this.room.step(FIXED_DT_S);
      if (until()) return true;
    }
    return false;
  }

  private clearInertia(): void {
    const s = this.state;
    s.angularRates.pitch = s.angularRates.roll = s.angularRates.yaw = 0;
    s.pullResponseG = s.rollResponseRadS = 0;
    s.gearDown = s.onGround = false;
    s.gearFrac = 0;
  }
}
