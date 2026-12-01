// Exakte Brüche mit BigInt für die Handrechnungen der Tests (kein eigener Test; node --test sucht nur *.test.js).
// Q.of(x): ganze Zahl, BigInt, Dezimalzahl als Text («7.9», «-25», «0.289») oder als Zahl (über ihren kürzesten Text,
// so wird 7.9 genau 79/10; Zahlen in Exponentenschreibweise werden abgelehnt). Q.frac(n, d): n/d.
// Rechnen: add, sub, mul, div, cmp; ceil und floor als Number; num() als Gleitkommazahl; dec() als Dezimaltext, wenn
// der Bruch eine endliche Dezimalzahl ist (sonst null).
'use strict';

function gcd(a, b) {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b) { const t = a % b; a = b; b = t; }
  return a;
}

class Q {
  constructor(n, d) {
    if (d === undefined) d = 1n;
    if (typeof n !== 'bigint' || typeof d !== 'bigint') throw new Error('Q braucht BigInt');
    if (d === 0n) throw new Error('Nenner 0');
    if (d < 0n) { n = -n; d = -d; }
    const g = gcd(n, d) || 1n;
    this.n = n / g;
    this.d = d / g;
  }

  static of(x) {
    if (x instanceof Q) return x;
    if (typeof x === 'bigint') return new Q(x, 1n);
    const s = typeof x === 'number' ? String(x) : x;
    if (typeof x === 'number' && (!Number.isFinite(x) || /e/i.test(s))) throw new Error('keine exakte Dezimalzahl: ' + x);
    const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
    if (!m) throw new Error('keine Dezimalzahl: ' + x);
    const frac = m[3] || '';
    const n = BigInt(m[2] + frac) * (m[1] ? -1n : 1n);
    return new Q(n, 10n ** BigInt(frac.length));
  }

  static frac(n, d) { return new Q(BigInt(n), BigInt(d)); }

  add(o) { o = Q.of(o); return new Q(this.n * o.d + o.n * this.d, this.d * o.d); }
  sub(o) { o = Q.of(o); return new Q(this.n * o.d - o.n * this.d, this.d * o.d); }
  mul(o) { o = Q.of(o); return new Q(this.n * o.n, this.d * o.d); }
  div(o) { o = Q.of(o); return new Q(this.n * o.d, this.d * o.n); }
  cmp(o) {
    o = Q.of(o);
    const x = this.n * o.d - o.n * this.d;
    return x < 0n ? -1 : (x > 0n ? 1 : 0);
  }
  eq(o) { return this.cmp(o) === 0; }

  // kleinste ganze Zahl ≥ this (BigInt teilt zur Null hin)
  ceil() {
    let q = this.n / this.d;
    if (this.n % this.d !== 0n && this.n > 0n) q += 1n;
    return Number(q);
  }
  // grösste ganze Zahl ≤ this
  floor() {
    let q = this.n / this.d;
    if (this.n % this.d !== 0n && this.n < 0n) q -= 1n;
    return Number(q);
  }
  num() { return Number(this.n) / Number(this.d); }

  // Dezimaltext («308.9075»), nur wenn der Nenner allein aus den Faktoren 2 und 5 besteht; sonst null
  dec() {
    let t = this.d, twos = 0, fives = 0;
    while (t % 2n === 0n) { t /= 2n; twos++; }
    while (t % 5n === 0n) { t /= 5n; fives++; }
    if (t !== 1n) return null;
    const e = Math.max(twos, fives);
    const scaled = this.n * (10n ** BigInt(e)) / this.d;
    const neg = scaled < 0n;
    const s = (neg ? -scaled : scaled).toString().padStart(e + 1, '0');
    return (neg ? '-' : '') + (e ? s.slice(0, s.length - e) + '.' + s.slice(s.length - e) : s);
  }

  toString() { return this.dec() || (this.n + '/' + this.d); }
}

module.exports = { Q };
