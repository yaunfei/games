import { _decorator, Color, Component, EventTouch, Graphics, Label, Node, UITransform, Vec3, view } from 'cc';
import { LEVEL_COUNT, getLevelConfig } from '../config/LevelConfig';
import { GameSession } from '../core/GameSession';
import { generateLevel } from '../core/LevelGenerator';
import { TouchFlow } from '../core/TouchFlow';
import { Level } from '../core/Types';
import { BoardView } from './BoardView';
import { BAD, GOOD, INK, LOCKED, PAPER, WHITE, makeButton, makeCard, makeLabel, makeNode } from './UiKit';

const { ccclass } = _decorator;

/** 每关免费的撤销、提示次数，以及加步数的最多次数；用完之后的激励视频放在正式版接入 */
const FREE_UNDO = 2;
const FREE_HINT = 3;
const MAX_EXTRA_STEPS = 2;

/**
 * 灰盒入口。把本组件挂到场景中带 Canvas 的节点上（直接挂在 Canvas 上即可），
 * 所有界面都在代码里创建，场景里不需要预先摆放任何东西。
 */
@ccclass('GameApp')
export class GameApp extends Component {
  private levelId = 1;
  private session: GameSession | null = null;
  private board: BoardView | null = null;
  private readonly flow = new TouchFlow();
  /** 快速点击后，正在等预览显示完再发射 */
  private pending = false;
  private undoLeft = FREE_UNDO;
  private hintLeft = FREE_HINT;
  private extraStepsUsed = 0;

  private scale = 1;
  private width = 0;
  private height = 0;
  private title: Label | null = null;
  private steps: Label | null = null;
  private combo: Label | null = null;
  private message: Label | null = null;
  private panel: Node | null = null;
  private readonly touchPoint = new Vec3();

  onLoad(): void {
    const size = view.getVisibleSize();
    this.width = size.width;
    this.height = size.height;
    this.scale = Math.min(size.width, size.height) / 750;
    this.buildBackground();
    this.buildHud();
    this.startLevel(this.levelId);
  }

  onDestroy(): void {
    this.unscheduleAllCallbacks();
  }

  // ---------- 关卡 ----------

  startLevel(id: number): void {
    if (id < 1 || id > LEVEL_COUNT) return;
    this.unscheduleAllCallbacks();
    this.flow.abort();
    this.pending = false;
    this.undoLeft = FREE_UNDO;
    this.hintLeft = FREE_HINT;
    this.extraStepsUsed = 0;
    this.closePanel();

    const level: Level | null = generateLevel(getLevelConfig(id));
    if (!level) return;
    this.levelId = id;
    if (this.board) this.board.node.destroy();
    this.session = new GameSession(level);
    const side = Math.max(120, Math.min(this.width * 0.92, this.height - 330 * this.scale));
    this.board = new BoardView(this.node, level, side);
    this.board.node.setPosition(0, -this.height / 2 + 150 * this.scale + side / 2, 0);
    this.board.node.on(Node.EventType.TOUCH_START, this.onTouchStart, this);
    this.board.node.on(Node.EventType.TOUCH_MOVE, this.onTouchMove, this);
    this.board.node.on(Node.EventType.TOUCH_END, this.onTouchEnd, this);
    this.board.node.on(Node.EventType.TOUCH_CANCEL, this.onTouchCancel, this);
    this.board.sync(this.session.state);
    this.refreshHud(level.config.hint ?? '');
  }

  private undo(): void {
    const session = this.session;
    if (!session || this.undoLeft <= 0) {
      this.showMessage('免费撤销次数已用完');
      return;
    }
    if (session.undo()) {
      this.undoLeft--;
      this.board?.sync(session.state);
      this.refreshHud('');
    }
  }

  private hint(): void {
    const session = this.session;
    if (!session) return;
    if (this.hintLeft <= 0) {
      this.showMessage('提示次数已用完');
      return;
    }
    const arrowId = session.hint();
    if (arrowId === undefined) return;
    this.hintLeft--;
    this.board?.pulse(arrowId);
    this.showMessage('这支箭头现在可以发射');
  }

  // ---------- 触摸：按住预览 → 滑出取消 → 松手发射 ----------

  private onTouchStart(event: EventTouch): void {
    if (!this.session || !this.board || this.pending) return;
    const arrowId = this.arrowUnder(event);
    if (arrowId === undefined) return;
    this.flow.begin(arrowId, Date.now());
    this.board.setPressed(arrowId, true);
    this.board.showPreview(this.session.preview(arrowId), arrowId);
  }

  private onTouchMove(event: EventTouch): void {
    if (!this.flow.isPressing || !this.session || !this.board) return;
    const pressedId = this.flow.arrowId as number;
    const onOriginal = this.arrowUnder(event) === pressedId;
    this.flow.move(onOriginal);
    this.board.setPressed(pressedId, onOriginal);
    if (onOriginal) this.board.showPreview(this.session.preview(pressedId), pressedId);
    else this.board.hidePreview();
  }

  private onTouchEnd(event: EventTouch): void {
    if (!this.flow.isPressing || !this.session || !this.board) return;
    const pressedId = this.flow.arrowId as number;
    const onOriginal = this.arrowUnder(event) === pressedId;
    const result = this.flow.end(onOriginal, Date.now());
    this.board.setPressed(pressedId, false);
    if (result.action !== 'launch') {
      // 滑出后松手：取消，不消耗步数
      this.board.hidePreview();
      return;
    }
    if (result.delayMs <= 0) {
      this.performLaunch(pressedId);
      return;
    }
    // 快速点击：先让预览停留够 MIN_PREVIEW_MS，再发射
    this.pending = true;
    const session = this.session;
    this.scheduleOnce(() => {
      this.pending = false;
      if (this.session === session) this.performLaunch(pressedId);
    }, result.delayMs / 1000);
  }

  private onTouchCancel(): void {
    this.flow.abort();
    this.board?.hidePreview();
  }

  /** 触摸点下方可见箭头的 id；点在空格或棋盘外时返回 undefined */
  private arrowUnder(event: EventTouch): number | undefined {
    if (!this.board || !this.session) return undefined;
    const point = event.getUILocation();
    const transform = this.board.node.getComponent(UITransform);
    if (!transform) return undefined;
    transform.convertToNodeSpaceAR(new Vec3(point.x, point.y, 0), this.touchPoint);
    const cell = this.board.cellAt(this.touchPoint.x, this.touchPoint.y);
    if (!cell) return undefined;
    return this.session.topArrowAt(cell[0], cell[1]);
  }

  private performLaunch(arrowId: number): void {
    const session = this.session;
    const board = this.board;
    if (!session || !board) return;
    board.hidePreview();
    const preview = session.preview(arrowId);
    const arrow = session.level.arrows[arrowId];
    const event = session.launch(arrowId);

    if (event.type === 'launch') {
      board.flyOut(arrowId, arrow.dir, preview.kind === 'clear' ? preview.path : []);
      board.sync(session.state);
      this.showMessage(event.combo >= 2 ? `连击 x${event.combo}` : '');
    } else if (event.type === 'blocked') {
      board.shake(arrowId);
      this.showMessage('被挡住了，消耗 1 步');
    } else if (event.type === 'locked') {
      board.shake(arrowId);
      this.showMessage(`还要清除 ${event.remaining} 支箭头才能解锁`);
    }
    this.refreshHud();
    if (session.getStatus() !== 'playing') this.scheduleOnce(this.showResult, 0.6);
  }

  // ---------- 界面 ----------

  /** 场景里相机的清屏色是黑色，而文字是深色，所以先铺一层纸张底色 */
  private buildBackground(): void {
    const g = makeNode('Background', this.node, this.width, this.height).addComponent(Graphics);
    g.fillColor = PAPER;
    g.rect(-this.width / 2, -this.height / 2, this.width, this.height);
    g.fill();
  }

  private buildHud(): void {
    const w = this.width;
    const h = this.height;
    const k = this.scale;
    this.title = makeLabel(this.node, '', 30 * k, INK, 260 * k, 44 * k);
    this.title.node.setPosition(0, h / 2 - 56 * k, 0);
    const nav = (text: string, x: number, delta: number): void => {
      const button = makeButton(this.node, text, 64 * k, 64 * k, 28 * k, () => this.startLevel(this.levelId + delta));
      button.node.setPosition(x, h / 2 - 56 * k, 0);
    };
    nav('<', -w / 2 + 60 * k, -1);
    nav('>', w / 2 - 60 * k, 1);

    this.steps = makeLabel(this.node, '', 26 * k, INK, w - 40 * k, 40 * k);
    this.steps.node.setPosition(0, h / 2 - 108 * k, 0);
    this.combo = makeLabel(this.node, '', 30 * k, GOOD, w - 40 * k, 40 * k);
    this.combo.node.setPosition(0, h / 2 - 152 * k, 0);
    this.message = makeLabel(this.node, '', 24 * k, BAD, w - 40 * k, 40 * k);
    this.message.node.setPosition(0, h / 2 - 196 * k, 0);

    const actions: Array<[string, () => void]> = [
      ['重开', () => this.startLevel(this.levelId)],
      ['撤销', () => this.undo()],
      ['提示', () => this.hint()],
    ];
    const bw = 170 * k;
    const bh = 76 * k;
    actions.forEach(([text, onClick], index) => {
      const button = makeButton(this.node, text, bw, bh, 28 * k, onClick);
      button.node.setPosition((index - 1) * (bw + 24 * k), -h / 2 + 70 * k, 0);
    });
  }

  /** 刷新顶部信息。传入 message 时替换提示文字，不传则保留 */
  private refreshHud(message?: string): void {
    const session = this.session;
    if (!session) return;
    this.title!.string = `第 ${this.levelId} 关`;
    // 剩余步数里，比剩余箭头多出来的部分就是还能点错几次
    const spare = session.state.stepsLeft - session.getRemaining();
    this.steps!.string = `步数 ${session.state.stepsLeft}　可点错 ${spare}`;
    this.steps!.color = spare <= 1 ? BAD : INK;
    const combo = session.getCombo();
    this.combo!.string = combo >= 2 ? `连击 x${combo}` : '';
    if (message !== undefined) this.showMessage(message);
  }

  private showMessage(text: string): void {
    this.unschedule(this.clearMessage);
    this.message!.string = text;
    if (text) this.scheduleOnce(this.clearMessage, 1.6);
  }

  private clearMessage = (): void => {
    if (this.message) this.message.string = '';
  };

  private openPanel(): Node {
    this.closePanel();
    const overlay = makeNode('Panel', this.node, this.width, this.height);
    const g = overlay.addComponent(Graphics);
    g.fillColor = new Color(0, 0, 0, 110);
    g.rect(-this.width / 2, -this.height / 2, this.width, this.height);
    g.fill();
    this.panel = overlay;
    return overlay;
  }

  private closePanel(): void {
    if (!this.panel) return;
    this.panel.destroy();
    this.panel = null;
  }

  private showResult = (): void => {
    const session = this.session;
    if (!session || session.getStatus() === 'playing') return;
    this.board?.hidePreview();
    const won = session.getStatus() === 'won';
    const k = this.scale;
    const panel = this.openPanel();
    const cw = 520 * k;
    const ch = 380 * k;
    const card = makeCard(panel, cw, ch, WHITE);

    const stars = session.stars();
    const title = won ? '过关！' : '步数不够了';
    const subtitle = won ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : `还剩 ${session.getRemaining()} 支箭头`;
    const heading = makeLabel(card, title, 40 * k, won ? GOOD : BAD, cw - 40 * k, 60 * k);
    heading.node.setPosition(0, ch / 2 - 70 * k, 0);
    const detail = makeLabel(card, subtitle, 40 * k, won ? LOCKED : INK, cw - 40 * k, 60 * k);
    detail.node.setPosition(0, ch / 2 - 140 * k, 0);

    const bw = 180 * k;
    const bh = 80 * k;
    const addButton = (text: string, x: number, onClick: () => void): void => {
      const button = makeButton(card, text, bw, bh, 28 * k, onClick);
      button.node.setPosition(x, -ch / 2 + 80 * k, 0);
    };
    if (won) {
      const hasNext = this.levelId < LEVEL_COUNT;
      addButton('重玩', hasNext ? -(bw / 2 + 20 * k) : 0, () => this.startLevel(this.levelId));
      if (hasNext) addButton('下一关', bw / 2 + 20 * k, () => this.startLevel(this.levelId + 1));
    } else {
      const canAddSteps = this.extraStepsUsed < MAX_EXTRA_STEPS;
      addButton('重试', canAddSteps ? -(bw / 2 + 20 * k) : 0, () => this.startLevel(this.levelId));
      if (canAddSteps) {
        addButton('+5 步', bw / 2 + 20 * k, () => {
          this.extraStepsUsed++;
          session.addSteps(5);
          this.closePanel();
          this.refreshHud('加了 5 步，继续！');
        });
      }
    }
  };
}
