import { winOf } from '../dom';
import { flatten, parseColor, toHex, type RGBA } from '../model/color';

const WHITE: RGBA = { r: 255, g: 255, b: 255, a: 1 };

interface Picture { source: CanvasImageSource; w: number; h: number }

function pictureOf(el: Element): Picture | null {
  switch (el.tagName) { // 弹出窗口里的元素不是主窗口的 HTMLImageElement，所以看标签名
    case 'IMG': { const source = el as HTMLImageElement; return { source, w: source.naturalWidth, h: source.naturalHeight }; }
    case 'VIDEO': { const source = el as HTMLVideoElement; return { source, w: source.videoWidth, h: source.videoHeight }; }
    case 'CANVAS': { const source = el as HTMLCanvasElement; return { source, w: source.width, h: source.height }; }
    default: return null;
  }
}

/** 图片 / 画布 / 视频上某一点的像素颜色；跨域内容读不到时返回 null。 */
function pixelAt(el: Element, x: number, y: number): RGBA | null {
  const picture = pictureOf(el);
  if (!picture) return null;
  const { source, w, h } = picture;
  const box = el.getBoundingClientRect();
  if (!w || !h || !box.width || !box.height) return null;
  const canvas = createEl('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  try {
    ctx.drawImage(source, Math.floor((x - box.left) / box.width * w), Math.floor((y - box.top) / box.height * h), 1, 1, 0, 0, 1, 1);
    const [r = 0, g = 0, b = 0, a = 0] = ctx.getImageData(0, 0, 1, 1).data;
    return { r, g, b, a: a / 255 };
  } catch {
    return null; // 跨域图片
  }
}

/** 一个元素在某一点上画出来的颜色，从上到下。 */
function paintsOf(el: Element, x: number, y: number): RGBA[] {
  const cs = winOf(el).getComputedStyle(el);
  // 单元格背景色是单色渐变；数据条那样的多色渐变算不出某一点的颜色，跳过
  const solid = /linear-gradient\((rgba?\([^)]*\)), \1\)/.exec(cs.backgroundImage)?.[1];
  return [pixelAt(el, x, y), solid ? parseColor(solid) : null, parseColor(cs.backgroundColor)]
    .filter((c): c is RGBA => c !== null && c.a > 0);
}

/** 页面上某一点显示出来的颜色（#rrggbb）：把那一点上的各层背景合成起来。 */
export function colorAt(doc: Document, x: number, y: number, skip: readonly Element[] = []): string {
  const layers: RGBA[] = [];
  for (const el of doc.elementsFromPoint(x, y)) {
    if (skip.includes(el)) continue;
    layers.push(...paintsOf(el, x, y));
    if (layers.some((c) => c.a >= 0.999)) break;
  }
  const page = parseColor(winOf(doc.body).getComputedStyle(doc.body).backgroundColor);
  return toHex(flatten(layers, page && page.a >= 1 ? page : WHITE));
}
