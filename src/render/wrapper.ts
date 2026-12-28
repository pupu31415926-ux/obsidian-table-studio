/**
 * 阅读视图里表格外面那层 .el-table 的样式（横向滚动、冻结滚动框、宽松行距的上下间距）
 * 由这里加的 class 控制。不用 CSS 父选择器 :has()：它会让每次改动都重新检查整个页面。
 */
export function syncWrapper(table: HTMLTableElement): void {
  const w = table.parentElement;
  if (!w?.classList.contains('el-table')) return;
  const cl = table.classList;
  w.classList.toggle('tt-wrap-sized', cl.contains('tt-sized'));
  w.classList.toggle('tt-wrap-frz', cl.contains('tt-frz-row') || cl.contains('tt-frz-col'));
  w.classList.toggle('tt-wrap-roomy', cl.contains('tt-d-c') || cl.contains('tt-d-s'));
}
