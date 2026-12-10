import { Button, Color, Graphics, Label, Layers, Node, UITransform } from 'cc';

/** 灰盒配色：纸张底 + 深色线 + 绿/红/黄三种状态色 */
export const INK = new Color(40, 44, 52);
export const PAPER = new Color(246, 243, 234);
export const GOOD = new Color(46, 160, 90);
export const BAD = new Color(214, 69, 56);
export const LOCKED = new Color(236, 170, 40);
export const ARROW = new Color(59, 111, 182);
export const WHITE = new Color(255, 255, 255);

/** 创建一个 UI 节点并设定内容尺寸（锚点在中心） */
export function makeNode(name: string, parent: Node, width: number, height: number): Node {
  const node = new Node(name);
  node.layer = Layers.Enum.UI_2D;
  parent.addChild(node);
  node.addComponent(UITransform).setContentSize(width, height);
  return node;
}

/** 创建一行文字。文字超出宽度时自动缩小 */
export function makeLabel(parent: Node, text: string, fontSize: number, color: Color, width: number, height: number): Label {
  const label = makeNode('Label', parent, width, height).addComponent(Label);
  label.string = text;
  label.fontSize = Math.round(fontSize);
  label.lineHeight = Math.round(fontSize * 1.25);
  label.color = color;
  label.horizontalAlign = Label.HorizontalAlign.CENTER;
  label.verticalAlign = Label.VerticalAlign.CENTER;
  label.overflow = Label.Overflow.SHRINK;
  return label;
}

/** 创建一个圆角按钮 */
export function makeButton(
  parent: Node,
  text: string,
  width: number,
  height: number,
  fontSize: number,
  onClick: () => void,
): Button {
  const node = makeNode('Button', parent, width, height);
  const g = node.addComponent(Graphics);
  g.fillColor = WHITE;
  g.strokeColor = INK;
  g.lineWidth = 3;
  g.roundRect(-width / 2, -height / 2, width, height, Math.min(14, height / 3));
  g.fill();
  g.stroke();
  makeLabel(node, text, fontSize, INK, width - 8, height - 6);
  const button = node.addComponent(Button);
  button.transition = Button.Transition.SCALE;
  button.zoomScale = 0.92;
  button.target = node;
  node.on(Button.EventType.CLICK, onClick);
  return button;
}

/** 创建一个纯色圆角面板 */
export function makeCard(parent: Node, width: number, height: number, fill: Color): Node {
  const node = makeNode('Card', parent, width, height);
  const g = node.addComponent(Graphics);
  g.fillColor = fill;
  g.strokeColor = INK;
  g.lineWidth = 3;
  g.roundRect(-width / 2, -height / 2, width, height, Math.min(20, height / 8));
  g.fill();
  g.stroke();
  return node;
}
