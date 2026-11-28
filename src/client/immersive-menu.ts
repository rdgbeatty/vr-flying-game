import { CanvasTexture, Group, InputComponent, LinearFilter, Mesh, MeshBasicMaterial,
  PlaneGeometry, SRGBColorSpace, type World } from '@iwsdk/core';

export interface MenuRow {
  id?: string;
  label: string;
  run?: () => void;
}

const controllerSides = ['left', 'right'] as const;

export class ImmersiveMenu {
  readonly root = new Group();
  private readonly canvas = document.createElement('canvas');
  private readonly ink = this.canvas.getContext('2d')!;
  private readonly texture = new CanvasTexture(this.canvas);
  private title = '';
  private detail = '';
  private rows: MenuRow[] = [];
  private selected = 0;
  private stickHeld = true;
  private triggerReady = false;
  private dirty = true;

  constructor(name: string, private readonly rowsPerPage = 7) {
    this.canvas.width = 640;
    this.canvas.height = 140 + rowsPerPage * 50;
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.minFilter = LinearFilter;
    this.texture.generateMipmaps = false;
    // Draw after objective sprites so their markers cannot cover a seated menu.
    const face = new Mesh(new PlaneGeometry(0.88, 0.88 * this.canvas.height / this.canvas.width), new MeshBasicMaterial({
      map: this.texture, toneMapped: false, transparent: true, depthTest: false, depthWrite: false,
    }));
    face.renderOrder = 30;
    this.root.name = name;
    this.root.visible = false;
    this.root.add(face);
  }

  set(title: string, detail: string, rows: MenuRow[]) {
    if (this.title !== title) this.selected = 0;
    else {
      const selected = this.rows[this.selected]?.id;
      if (selected) this.selected = Math.max(0, rows.findIndex((row) => row.id === selected));
    }
    this.dirty ||= this.title !== title || this.detail !== detail || this.rows.length !== rows.length ||
      rows.some((row, index) => row.id !== this.rows[index]?.id || row.label !== this.rows[index]?.label ||
        Boolean(row.run) !== Boolean(this.rows[index]?.run));
    this.title = title;
    this.detail = detail;
    this.rows = rows;
    this.selected = Math.min(this.selected, Math.max(0, rows.length - 1));
  }

  disarm() {
    this.stickHeld = true;
    this.triggerReady = false;
  }

  update(world: World, active: boolean) {
    if (!active) this.disarm();
    else {
      let vertical = 0;
      let held = false;
      let pressed = false;
      let tracked = false;
      for (const side of controllerSides) {
        const pad = world.input.xr.gamepads[side];
        if (!pad?.inputSource) continue;
        tracked = true;
        const y = pad.getAxesValues(InputComponent.Thumbstick)?.y ?? 0;
        if (Math.abs(y) > Math.abs(vertical)) vertical = y;
        held ||= pad.getButtonPressed(InputComponent.Trigger);
        pressed ||= pad.getButtonDown(InputComponent.Trigger);
      }
      if (!tracked) this.disarm();
      else {
        if (Math.abs(vertical) < 0.28) this.stickHeld = false;
        else if (!this.stickHeld && Math.abs(vertical) > 0.55 && this.rows.length) {
          this.stickHeld = true;
          this.selected = (this.selected + Math.sign(vertical) + this.rows.length) % this.rows.length;
          this.dirty = true;
        }
        if (!held) this.triggerReady = true;
        if (pressed && this.triggerReady) {
          this.triggerReady = false;
          this.rows[this.selected]?.run?.();
        }
      }
    }
    if (this.dirty) this.draw();
  }

  private draw() {
    this.dirty = false;
    const { ink } = this;
    ink.fillStyle = '#142b36';
    ink.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ink.fillStyle = '#f6fff9';
    ink.font = 'bold 29px system-ui';
    ink.fillText(this.title, 25, 37, 590);
    ink.fillStyle = '#b8d8dc';
    ink.font = '18px system-ui';
    ink.fillText(this.detail, 25, 65, 590);
    const { rowsPerPage } = this;
    const footer = this.canvas.height - 22;
    const start = Math.floor(this.selected / rowsPerPage) * rowsPerPage;
    for (let i = start; i < Math.min(start + rowsPerPage, this.rows.length); i++) {
      const row = this.rows[i];
      const y = 82 + (i - start) * 50;
      ink.fillStyle = i === this.selected ? '#a1e7d3' : '#214956';
      ink.fillRect(24, y, 592, 43);
      ink.fillStyle = i === this.selected ? '#112c35' : row.run ? '#f6fff9' : '#abc2c6';
      ink.font = '23px system-ui';
      ink.fillText(row.label, 41, y + 30, 554);
    }
    ink.fillStyle = '#bbd9d8';
    ink.font = '18px system-ui';
    ink.fillText('Thumbstick ↑ ↓    ·    Trigger to select', 25, footer);
    if (this.rows.length > rowsPerPage) {
      ink.textAlign = 'right';
      ink.fillText(`${start / rowsPerPage + 1} / ${Math.ceil(this.rows.length / rowsPerPage)}`, 615, footer);
      ink.textAlign = 'left';
    }
    this.texture.needsUpdate = true;
  }
}
