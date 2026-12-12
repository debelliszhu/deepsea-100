/**
 * @file tinyemitter.js
 * @description 等价 TinyEmitter 的 ESM 实现（基线是 UMD，浏览器 import 会
 *              `does not provide an export named 'default'`）。
 *              语义逐行对齐原实现，不改任何调用方：
 *              `off(type)` 单参时清空该 type；`once` 的内层用普通函数，
 *              这样 `arguments` 属于内层函数（箭头函数会取到外层 once 的实参）。
 */
export default class TinyEmitter {
  constructor() {
    this.e = {};
  }

  on(type, fn, ctx) {
    const e = this.e || (this.e = {});
    (e[type] || (e[type] = [])).push({ fn, ctx });
    return this;
  }

  once(type, fn, ctx) {
    const self = this;
    const l = function () {
      self.off(type, l);
      fn.apply(ctx, arguments);
    };
    l._ = fn;
    return this.on(type, l, ctx);
  }

  emit(type, ...args) {
    const e = this.e || (this.e = {});
    const handlers = (e[type] || []).slice();
    for (const h of handlers) h.fn.apply(h.ctx, args);
    return this;
  }

  off(type, fn) {
    const e = this.e || (this.e = {});
    const ev = e[type];
    const live = [];
    if (ev && fn) {
      for (const h of ev) if (h.fn !== fn && h.fn._ !== fn) live.push(h);
    }
    if (live.length) e[type] = live;
    else delete e[type];
    return this;
  }
}
