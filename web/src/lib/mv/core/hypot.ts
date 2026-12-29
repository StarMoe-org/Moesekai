/**
 * `Math.hypot` of three numbers, and of two, as V8 (Chrome, Edge, Node) works it out, number for
 * number: the largest of their sizes found, each divided by it and squared, the squares added up
 * with Kahan's compensation, and the root of the sum times the largest; Infinity where one is
 * infinite, NaN where one is NaN otherwise, 0 where all are 0. V8 makes `Math.hypot` a call of a
 * builtin that takes its arguments as an array, which in the particles' inner loops costs more than
 * the sum; this does the same sums inline. In other engines `Math.hypot` may round in its last bit
 * otherwise; these give V8's numbers there too.
 */
export function mvHypot3(x: number, y: number, z: number): number {
    const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
    let max = 0;
    if (ax > max) max = ax;
    if (ay > max) max = ay;
    if (az > max) max = az;
    if (max === Infinity) return Infinity;
    if (ax !== ax || ay !== ay || az !== az) return NaN;
    if (max === 0) return 0;
    let sum = 0, compensation = 0;
    let n = ax / max, summand = n * n - compensation, preliminary = sum + summand;
    compensation = preliminary - sum - summand;
    sum = preliminary;
    n = ay / max;
    summand = n * n - compensation;
    preliminary = sum + summand;
    compensation = preliminary - sum - summand;
    sum = preliminary;
    n = az / max;
    summand = n * n - compensation;
    preliminary = sum + summand;
    sum = preliminary;
    return Math.sqrt(sum) * max;
}

/** `Math.hypot` of two numbers as V8 works it out (`mvHypot3`). */
export function mvHypot2(x: number, y: number): number {
    const ax = Math.abs(x), ay = Math.abs(y);
    let max = 0;
    if (ax > max) max = ax;
    if (ay > max) max = ay;
    if (max === Infinity) return Infinity;
    if (ax !== ax || ay !== ay) return NaN;
    if (max === 0) return 0;
    let sum = 0, compensation = 0;
    let n = ax / max, summand = n * n - compensation, preliminary = sum + summand;
    compensation = preliminary - sum - summand;
    sum = preliminary;
    n = ay / max;
    summand = n * n - compensation;
    preliminary = sum + summand;
    sum = preliminary;
    return Math.sqrt(sum) * max;
}
