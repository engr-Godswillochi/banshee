// Reed-Solomon over GF(2^8), primitive polynomial 0x11d, first consecutive root alpha^0.
// Polynomials are arrays of coefficients, highest degree first.
// A codeword of n bytes with `nsym` parity bytes corrects up to floor(nsym / 2) byte errors.

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}

export class ReedSolomonError extends Error {}

function mul(x: number, y: number): number {
  if (x === 0 || y === 0) return 0;
  return EXP[LOG[x] + LOG[y]];
}

function div(x: number, y: number): number {
  if (y === 0) throw new ReedSolomonError('division by zero');
  if (x === 0) return 0;
  return EXP[(LOG[x] + 255 - LOG[y]) % 255];
}

function pow(x: number, power: number): number {
  return EXP[(((LOG[x] * power) % 255) + 255) % 255];
}

function inverse(x: number): number {
  return EXP[255 - LOG[x]];
}

function polyScale(p: number[], x: number): number[] {
  return p.map((c) => mul(c, x));
}

function polyAdd(p: number[], q: number[]): number[] {
  const r = new Array<number>(Math.max(p.length, q.length)).fill(0);
  for (let i = 0; i < p.length; i++) r[i + r.length - p.length] = p[i];
  for (let i = 0; i < q.length; i++) r[i + r.length - q.length] ^= q[i];
  return r;
}

function polyMul(p: number[], q: number[]): number[] {
  const r = new Array<number>(p.length + q.length - 1).fill(0);
  for (let j = 0; j < q.length; j++) {
    for (let i = 0; i < p.length; i++) r[i + j] ^= mul(p[i], q[j]);
  }
  return r;
}

function polyEval(p: ArrayLike<number>, x: number): number {
  let y = p[0];
  for (let i = 1; i < p.length; i++) y = mul(y, x) ^ p[i];
  return y;
}

function polyDiv(dividend: number[], divisor: number[]): [number[], number[]] {
  const out = dividend.slice();
  for (let i = 0; i < dividend.length - (divisor.length - 1); i++) {
    const coef = out[i];
    if (coef === 0) continue;
    for (let j = 1; j < divisor.length; j++) {
      if (divisor[j] !== 0) out[i + j] ^= mul(divisor[j], coef);
    }
  }
  const sep = out.length - (divisor.length - 1);
  return [out.slice(0, sep), out.slice(sep)];
}

const generatorCache = new Map<number, number[]>();

function generator(nsym: number): number[] {
  let g = generatorCache.get(nsym);
  if (!g) {
    g = [1];
    for (let i = 0; i < nsym; i++) g = polyMul(g, [1, pow(2, i)]);
    generatorCache.set(nsym, g);
  }
  return g;
}

/** Appends `nsym` parity bytes to `message`. Total length must not exceed 255. */
export function rsEncode(message: Uint8Array, nsym: number): Uint8Array {
  if (message.length + nsym > 255) throw new ReedSolomonError('codeword longer than 255 bytes');
  const gen = generator(nsym);
  const out = new Uint8Array(message.length + nsym);
  out.set(message);
  for (let i = 0; i < message.length; i++) {
    const coef = out[i];
    if (coef === 0) continue;
    for (let j = 1; j < gen.length; j++) out[i + j] ^= mul(gen[j], coef);
  }
  out.set(message);
  return out;
}

function syndromes(codeword: ArrayLike<number>, nsym: number): number[] {
  // Leading zero keeps the indexing used by the Berlekamp-Massey step below.
  const synd = [0];
  for (let i = 0; i < nsym; i++) synd.push(polyEval(codeword, pow(2, i)));
  return synd;
}

function errorLocator(synd: number[], nsym: number): number[] {
  let errLoc = [1];
  let oldLoc = [1];
  const shift = synd.length - nsym;
  for (let i = 0; i < nsym; i++) {
    const k = i + shift;
    let delta = synd[k];
    for (let j = 1; j < errLoc.length; j++) delta ^= mul(errLoc[errLoc.length - 1 - j], synd[k - j]);
    oldLoc = [...oldLoc, 0];
    if (delta !== 0) {
      if (oldLoc.length > errLoc.length) {
        const newLoc = polyScale(oldLoc, delta);
        oldLoc = polyScale(errLoc, inverse(delta));
        errLoc = newLoc;
      }
      errLoc = polyAdd(errLoc, polyScale(oldLoc, delta));
    }
  }
  while (errLoc.length && errLoc[0] === 0) errLoc.shift();
  if ((errLoc.length - 1) * 2 > nsym) throw new ReedSolomonError('too many errors');
  return errLoc;
}

function findErrors(errLocReversed: number[], n: number): number[] {
  const errs = errLocReversed.length - 1;
  const positions: number[] = [];
  for (let i = 0; i < n; i++) {
    if (polyEval(errLocReversed, pow(2, i)) === 0) positions.push(n - 1 - i);
  }
  if (positions.length !== errs) throw new ReedSolomonError('could not locate errors');
  return positions;
}

function correctErrata(codeword: number[], synd: number[], errPos: number[]): number[] {
  const coefPos = errPos.map((p) => codeword.length - 1 - p);
  let errataLoc = [1];
  for (const i of coefPos) errataLoc = polyMul(errataLoc, polyAdd([1], [pow(2, i), 0]));

  const [, remainder] = polyDiv(
    polyMul(synd.slice().reverse(), errataLoc),
    [1, ...new Array<number>(errataLoc.length).fill(0)],
  );
  const errEval = remainder.reverse();

  const X = coefPos.map((p) => pow(2, -(255 - p)));
  const E = new Array<number>(codeword.length).fill(0);
  X.forEach((Xi, i) => {
    const XiInv = inverse(Xi);
    let locPrime = 1;
    for (let j = 0; j < X.length; j++) {
      if (j !== i) locPrime = mul(locPrime, 1 ^ mul(XiInv, X[j]));
    }
    if (locPrime === 0) throw new ReedSolomonError('could not find error magnitude');
    const y = mul(Xi, polyEval(errEval.slice().reverse(), XiInv));
    E[errPos[i]] = div(y, locPrime);
  });
  return polyAdd(codeword, E);
}

export interface RsDecodeResult {
  message: Uint8Array;
  /** Number of byte errors that were corrected. */
  corrected: number;
}

/** Decodes a codeword produced by `rsEncode`, correcting up to nsym/2 byte errors. Throws ReedSolomonError if it cannot. */
export function rsDecode(codeword: Uint8Array, nsym: number): RsDecodeResult {
  if (codeword.length <= nsym) throw new ReedSolomonError('codeword too short');
  let word = Array.from(codeword);
  const synd = syndromes(word, nsym);
  if (synd.every((s) => s === 0)) return { message: codeword.slice(0, -nsym), corrected: 0 };

  const errLoc = errorLocator(synd, nsym);
  const errPos = findErrors(errLoc.slice().reverse(), word.length);
  word = correctErrata(word, synd, errPos);
  if (syndromes(word, nsym).some((s) => s !== 0)) throw new ReedSolomonError('could not correct message');
  return { message: Uint8Array.from(word.slice(0, -nsym)), corrected: errPos.length };
}
