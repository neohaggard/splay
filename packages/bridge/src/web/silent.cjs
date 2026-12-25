/** Stands in for Expo's error overlay. Anything may be called on it, and nothing happens. */
const silent = new Proxy(function () {}, {
  get: (target, key) => (key === "__esModule" ? true : key === "then" || typeof key === "symbol" ? undefined : key === "prototype" ? target.prototype : silent),
  apply: () => undefined,
})
module.exports = silent
