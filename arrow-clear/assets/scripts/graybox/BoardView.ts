import { Color, Graphics, Label, Node, Tween, UIOpacity, Vec3, tween } from 'cc';
import { ArrowData, Direction, LaunchState, Level, LevelState } from '../core/Types';
import { MoveValidator } from '../core/MoveValidator';
import { ARROW, BAD, GOOD, INK, LOCKED, PAPER, WHITE, makeLabel, makeNode } from './UiKit';

const DX = [0, 1, 0, -1];
const DY = [1, 0, -1, 0];

/** 箭头轮廓（朝上），坐标单位是格子边长 */
const SHAPE: Array<[number, number]> = [
  [0, 0.46],
  [-0.38, 0.06],
  [-0.16, 0.06],
  [-0.16, -0.46],
  [0.16, -0.46],
  [0.16, 0.06],
  [0.38, 0.06],
];

function drawArrow(g: Graphics, cell: number, fill: Color, stacked: boolean): void {
  g.clear();
  if (stacked) {
    // 叠层：右下角露出下层箭头的一角
    g.fillColor = new Color(150, 158, 170);
    g.roundRect(-cell * 0.12, -cell * 0.54, cell * 0.5, cell * 0.5, cell * 0.08);
    g.fill();
    g.strokeColor = WHITE;
    g.lineWidth = 2;
    g.stroke();
  }
  g.fillColor = fill;
  g.moveTo(SHAPE[0][0] * cell, SHAPE[0][1] * cell);
  for (let i = 1; i < SHAPE.length; i++) g.lineTo(SHAPE[i][0] * cell, SHAPE[i][1] * cell);
  g.close();
  g.fill();
  g.strokeColor = WHITE;
  g.lineWidth = 2;
  g.stroke();
}

/** 往当前路径里加一条虚线，由调用者负责 stroke */
function dashTo(g: Graphics, x1: number, y1: number, x2: number, y2: number, dash: number, gap: number): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = Math.sqrt(dx * dx + dy * dy);
  if (length < 1) return;
  const ux = dx / length;
  const uy = dy / length;
  for (let start = 0; start < length; start += dash + gap) {
    const end = Math.min(start + dash, length);
    g.moveTo(x1 + ux * start, y1 + uy * start);
    g.lineTo(x1 + ux * end, y1 + uy * end);
  }
}

/**
 * 棋盘灰盒视图：格子、箭头、路径预览和简单动画全部用 Graphics 绘制，不依赖美术资源。
 * 只负责“画”和“动”，不保存任何对局规则；局面一律以传入的 LevelState 为准。
 */
export class BoardView {
  readonly node: Node;
  private readonly level: Level;
  private readonly validator: MoveValidator;
  private readonly byId = new Map<number, ArrowData>();
  /** 叠层格子里压在上面的箭头 id */
  private readonly stackTops = new Set<number>();
  private readonly side: number;
  private readonly cell: number;
  private readonly originX: number;
  private readonly originY: number;
  private readonly arrowLayer: Node;
  private readonly pathG: Graphics;
  private readonly fxG: Graphics;
  private readonly arrowNodes = new Map<number, Node>();
  private readonly badges = new Map<number, Label>();

  constructor(parent: Node, level: Level, side: number) {
    this.level = level;
    this.validator = new MoveValidator(level);
    for (const arrow of level.arrows) this.byId.set(arrow.id, arrow);
    for (const topId of this.validator.cover.values()) this.stackTops.add(topId);
    this.side = side;
    this.cell = (side - 20) / Math.max(level.config.width, level.config.height);
    this.originX = -(level.config.width * this.cell) / 2;
    this.originY = -(level.config.height * this.cell) / 2;

    this.node = makeNode('Board', parent, side, side);
    this.drawBase();
    this.pathG = makeNode('Path', this.node, side, side).addComponent(Graphics);
    this.arrowLayer = makeNode('Arrows', this.node, side, side);
    this.fxG = makeNode('Fx', this.node, side, side).addComponent(Graphics);
  }

  /** 棋盘节点的局部坐标 → 格子坐标；不在棋盘内返回 null */
  cellAt(localX: number, localY: number): [number, number] | null {
    const x = Math.floor((localX - this.originX) / this.cell);
    const y = Math.floor((localY - this.originY) / this.cell);
    if (x < 0 || y < 0 || x >= this.level.config.width || y >= this.level.config.height) return null;
    return [x, y];
  }

  /** 把视图同步到局面：补上出现的箭头、移除消失的箭头、刷新锁链标记 */
  sync(state: LevelState): void {
    for (const arrow of this.level.arrows) {
      const node = this.arrowNodes.get(arrow.id);
      const visible = this.validator.isExposed(state, arrow);
      if (visible && !node) {
        this.createArrow(arrow);
        this.popIn(this.arrowNodes.get(arrow.id));
      } else if (!visible && node) {
        node.destroy();
        this.arrowNodes.delete(arrow.id);
        this.badges.delete(arrow.id);
      }
      if (visible) this.refreshArrow(arrow, state.clearedCount);
    }
  }

  /** 按住时箭头抬起，滑出后落回 */
  setPressed(arrowId: number, pressed: boolean): void {
    const node = this.arrowNodes.get(arrowId);
    if (!node) return;
    Tween.stopAllByTarget(node);
    const s = pressed ? 1.15 : 1;
    node.setScale(s, s, 1);
  }

  /** 路径预览：绿色实线 = 畅通；红色虚线 = 被挡并圈出阻挡箭头；黄色圆环 = 锁链未满足 */
  showPreview(state: LaunchState, arrowId: number): void {
    this.hidePreview();
    const arrow = this.byId.get(arrowId);
    if (!arrow) return;
    const from = this.centerOf(arrow);
    if (state.kind === 'clear') {
      const step = (state.path.length + 0.5) * this.cell;
      this.pathG.strokeColor = new Color(GOOD.r, GOOD.g, GOOD.b, 150);
      this.pathG.lineWidth = this.cell * 0.24;
      this.pathG.moveTo(from.x, from.y);
      this.pathG.lineTo(from.x + DX[arrow.dir] * step, from.y + DY[arrow.dir] * step);
      this.pathG.stroke();
    } else if (state.kind === 'blocked') {
      const blocker = this.byId.get(state.blockerId);
      if (!blocker) return;
      const to = this.centerOf(blocker);
      this.pathG.strokeColor = BAD;
      this.pathG.lineWidth = this.cell * 0.12;
      dashTo(this.pathG, from.x, from.y, to.x, to.y, this.cell * 0.16, this.cell * 0.12);
      this.pathG.stroke();
      this.fxG.strokeColor = BAD;
      this.fxG.lineWidth = 5;
      this.fxG.roundRect(to.x - this.cell / 2 + 2, to.y - this.cell / 2 + 2, this.cell - 4, this.cell - 4, this.cell * 0.15);
      this.fxG.stroke();
    } else if (state.kind === 'locked') {
      this.fxG.strokeColor = LOCKED;
      this.fxG.lineWidth = 5;
      this.fxG.circle(from.x, from.y, this.cell * 0.56);
      this.fxG.stroke();
    }
  }

  hidePreview(): void {
    this.pathG.clear();
    this.fxG.clear();
  }

  /** 发射动画：箭头沿方向飞出棋盘，路径上的格子依次闪一下 */
  flyOut(arrowId: number, dir: Direction, path: Array<[number, number]>): void {
    const node = this.arrowNodes.get(arrowId);
    this.arrowNodes.delete(arrowId);
    this.badges.delete(arrowId);
    if (!node) return;
    this.flashCells(path, GOOD);
    Tween.stopAllByTarget(node);
    const start = node.position.clone();
    const distance = this.side + this.cell;
    const end = new Vec3(start.x + DX[dir] * distance, start.y + DY[dir] * distance, 0);
    tween(node)
      .to(0.3, { position: end, scale: new Vec3(0.75, 1.25, 1) }, { easing: 'quadIn' })
      .call(() => node.destroy())
      .start();
  }

  /** 原地左右抖动（被阻挡、锁链未满足） */
  shake(arrowId: number): void {
    const node = this.arrowNodes.get(arrowId);
    if (!node) return;
    const arrow = this.byId.get(arrowId);
    if (!arrow) return;
    const home = this.centerOf(arrow);
    const amp = this.cell * 0.12;
    const at = (dx: number): Vec3 => new Vec3(home.x + dx, home.y, 0);
    Tween.stopAllByTarget(node);
    tween(node)
      .to(0.04, { position: at(amp) })
      .to(0.04, { position: at(-amp) })
      .to(0.04, { position: at(amp) })
      .to(0.04, { position: at(0) })
      .start();
  }

  /** 放大缩小两次，用来标出提示的箭头 */
  pulse(arrowId: number): void {
    const node = this.arrowNodes.get(arrowId);
    if (!node) return;
    Tween.stopAllByTarget(node);
    const big = new Vec3(1.25, 1.25, 1);
    const normal = new Vec3(1, 1, 1);
    tween(node)
      .to(0.15, { scale: big })
      .to(0.15, { scale: normal })
      .to(0.15, { scale: big })
      .to(0.15, { scale: normal })
      .start();
  }

  private centerOf(arrow: ArrowData): Vec3 {
    return new Vec3(
      this.originX + (arrow.x + 0.5) * this.cell,
      this.originY + (arrow.y + 0.5) * this.cell,
      0,
    );
  }

  private drawBase(): void {
    const g = this.node.addComponent(Graphics);
    const { width, height, holes } = this.level.config;
    const c = this.cell;
    const x0 = this.originX;
    const y0 = this.originY;
    const w = width * c;
    const h = height * c;
    g.fillColor = PAPER;
    g.roundRect(x0 - 10, y0 - 10, w + 20, h + 20, 16);
    g.fill();
    g.strokeColor = INK;
    g.lineWidth = 3;
    g.stroke();

    // 不可用格：颜色更深，不画箭头
    g.fillColor = new Color(214, 209, 196);
    for (const [x, y] of holes) g.rect(x0 + x * c, y0 + y * c, c, c);
    g.fill();

    g.strokeColor = new Color(196, 190, 176);
    g.lineWidth = 1.5;
    for (let i = 1; i < width; i++) {
      g.moveTo(x0 + i * c, y0);
      g.lineTo(x0 + i * c, y0 + h);
    }
    for (let j = 1; j < height; j++) {
      g.moveTo(x0, y0 + j * c);
      g.lineTo(x0 + w, y0 + j * c);
    }
    g.stroke();
  }

  private createArrow(arrow: ArrowData): void {
    const c = this.cell;
    const node = makeNode('Arrow' + arrow.id, this.arrowLayer, c, c);
    node.setPosition(this.centerOf(arrow));
    // 箭头图形固定朝上，靠节点旋转表示方向
    node.angle = -90 * arrow.dir;
    node.addComponent(Graphics);
    this.arrowNodes.set(arrow.id, node);
    this.refreshArrow(arrow, 0);

    if ((arrow.lockRequirement ?? 0) > 0) {
      const size = c * 0.42;
      const badge = makeNode('LockBadge', node, size, size);
      badge.setPosition(0, -c * 0.12, 0);
      // 抵消箭头的旋转，让数字保持正立
      badge.angle = 90 * arrow.dir;
      const bg = badge.addComponent(Graphics);
      bg.fillColor = LOCKED;
      bg.circle(0, 0, size / 2);
      bg.fill();
      bg.strokeColor = WHITE;
      bg.lineWidth = 2;
      bg.stroke();
      this.badges.set(arrow.id, makeLabel(badge, '', c * 0.24, INK, size, size));
    }
  }

  /** 箭头颜色和角标数字随锁链状态变化 */
  private refreshArrow(arrow: ArrowData, clearedCount: number): void {
    const node = this.arrowNodes.get(arrow.id);
    if (!node) return;
    const remaining = Math.max(0, (arrow.lockRequirement ?? 0) - clearedCount);
    const g = node.getComponent(Graphics);
    if (g) drawArrow(g, this.cell, remaining > 0 ? LOCKED : ARROW, this.stackTops.has(arrow.id));
    const badge = this.badges.get(arrow.id);
    if (badge) {
      badge.string = String(remaining);
      badge.node.active = remaining > 0;
    }
  }

  private popIn(node: Node | undefined): void {
    if (!node) return;
    node.setScale(0.2, 0.2, 1);
    tween(node).to(0.15, { scale: new Vec3(1, 1, 1) }).start();
  }

  /** 一组格子亮起后淡出 */
  private flashCells(cells: Array<[number, number]>, color: Color): void {
    if (cells.length === 0) return;
    const c = this.cell;
    const node = makeNode('Flash', this.node, this.side, this.side);
    const g = node.addComponent(Graphics);
    g.fillColor = new Color(color.r, color.g, color.b, 110);
    for (const [x, y] of cells) {
      g.roundRect(this.originX + x * c + c * 0.08, this.originY + y * c + c * 0.08, c * 0.84, c * 0.84, c * 0.12);
    }
    g.fill();
    const opacity = node.addComponent(UIOpacity);
    tween(opacity)
      .to(0.4, { opacity: 0 })
      .call(() => node.destroy())
      .start();
  }
}
