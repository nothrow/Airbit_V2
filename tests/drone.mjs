// Runs the extension's real source against a simulated board: the chips answer on the level of
// I2C bytes, and a noisy physical model with motor lag moves the drone. Time is virtual.
import fs from 'node:fs'
import ts from 'typescript'

const root = new URL('../', import.meta.url)
const files = JSON.parse(fs.readFileSync(new URL('pxt.json', root))).files.filter(f => f.endsWith('.ts'))
let source = files.map(f => fs.readFileSync(new URL(f, root), 'utf8')).join('\n')
// Background loops become generators, so that the virtual scheduler can interleave them.
const replace = (from, to) => {
    if (!source.includes(from)) throw new Error('harness is out of date: ' + from)
    source = source.replaceAll(from, to)
}
replace('function run() {', 'function* run() {')
replace('basic.pause(nextStep - now)', 'yield nextStep - now')
replace('draw(picture())\n            basic.pause(PERIOD)', 'draw(picture())\n            yield PERIOD')
// The board is real here, so the simulator's fallback must not run.
replace('        simulated = true\n', '        if (i2crr.simulator) simulated = true; else i2crr.setI2CPins()\n')
const code = ts.transpileModule(source, { compilerOptions: { target: 'ES2022' } }).outputText
const TICK = 4      // ms, the micro:bit scheduler wakes sleeping code only this often

Math.constrain ??= (v, lo, hi) => Math.min(Math.max(v, lo), hi)

class Buf extends Uint8Array {
    getNumber(format, at) {
        if (format === 'Int16BE') return (this[at] << 8 | this[at + 1]) << 16 >> 16
        const value = this[at] | this[at + 1] << 8
        if (format === 'UInt16LE') return value
        if (format === 'Int16LE') return value << 16 >> 16
        throw new Error(format)
    }
}

// The example chip from the BMP280 datasheet.
export const FACTORY = [27504, 26435, -1000, 36477, -10685, 3024, 2855, 140, -7, 15500, -14600, 6000]

export function createDrone(options = {}) {
    const w = {
        time: 0, seed: 1, motors: [0, 0, 0, 0], thrust: [0, 0, 0, 0],
        h: 0, v: 0, f: 0, r: 0, y: 0, fr: 0, rr: 0, yr: 0,
        lag: 0.06, agility: 1, vibration: 0.3, accError: 0, voltage: 4000, hoverAt: 140, bias: [40, -60, 25],
        gyro: true, pca: true,
        // An optional barometer: address, chip id, noise in Pa, push of the propellers' wind near the ground in Pa.
        baro: 0, baroId: 0x58, pressureNoise: 1.5, wash: 0, weather: 101000, stuckUntil: 0, stuckMs: 0, connects: 0,
        writes: 0, lastWrite: 0, maxGap: 0, onFloor: true, shake: 0,
        lights: new Set(), cleared: 0, simulator: false, ...options
    }
    const noise = () => {
        let s = 0
        for (let i = 0; i < 6; i++) {
            w.seed = (Math.imul(w.seed, 1103515245) + 12345) & 0x7fffffff
            s += w.seed / 0x7fffffff - 0.5
        }
        return s * 1.41
    }

    // ---- physics, order of motors: front left, front right, back left, back right
    function physics(dt) {
        const strength = 1 - (4000 - w.voltage) / 4000 * 1.2
        for (let i = 0; i < 4; i++) {
            const target = (w.motors[i] / w.hoverAt) ** 2 * strength
            w.thrust[i] += (target - w.thrust[i]) * Math.min(dt / w.lag, 1)
        }
        const [fl, fr, bl, br] = w.thrust
        w.fr += ((bl + br - fl - fr) * 9000 * w.agility - w.fr * 1) * dt + noise() * w.vibration
        w.rr += ((fl + bl - fr - br) * 9000 * w.agility - w.rr * 1) * dt + noise() * w.vibration
        w.yr += ((fr + bl - fl - br) * 1400 - w.yr * 0.5) * dt
        w.f += w.fr * dt; w.r += w.rr * dt; w.y += w.yr * dt
        const lift = (fl + fr + bl + br) / 4 * Math.cos(w.f / 57.3) * Math.cos(w.r / 57.3)
        w.a = (lift - 1) * 981 - w.v * 0.3
        w.v += w.a * dt; w.h += w.v * dt
        if (w.h <= 0) {
            w.h = 0; w.a = 0; w.v = Math.max(w.v, 0)
            if (w.lying) { w.r = w.lying; w.fr = w.rr = 0 } else if (w.onFloor) { w.f = w.r = w.fr = w.rr = 0; w.yr *= 0.9 }
        }
        w.voltage -= (fl + fr + bl + br) * dt * 0.5
    }

    // ---- scheduler
    const fibers = []
    let depth = 0
    function advance(ms) {
        const end = w.time + ms
        while (w.time < end - 1e-9) {
            const dt = Math.min(1, end - w.time)
            w.time += dt
            physics(dt / 1000)
        }
    }
    function runDue() {
        for (const f of fibers) {
            if (!f.done && f.wake <= w.time) {
                const { value, done } = f.gen.next()
                f.done = done
                if (!done) f.wake = Math.ceil((w.time + value) / TICK) * TICK
            }
        }
    }
    function pause(ms) {
        const end = Math.ceil((w.time + ms) / TICK + 1e-9) * TICK
        while (w.time < end) {
            advance(Math.ceil((w.time + 1e-6) / TICK) * TICK - w.time)
            runDue()
        }
    }

    // ---- chips
    const alive = { 98: () => w.pca, 104: () => w.gyro }
    const pcaRegisters = new Uint8Array(16)
    let reg = {}, measures = false, sampledAt = -1, sample = 0x80000
    function bus(chip, bytes) {
        advance((bytes + 1) * 0.09 + 0.05)
        if (w.time < w.stuckUntil) { advance(w.stuckMs); return false }
        return chip === w.baro || !!alive[chip]?.()
    }
    const word = (out, at, v) => {
        v = Math.max(-32768, Math.min(32767, Math.round(v))) & 0xFFFF
        out[at] = v >> 8; out[at + 1] = v & 255
    }
    const pins = {
        createBuffer: n => new Buf(n),
        createBufferFromArray: a => Buf.from(a),
        analogReadPin: () => (w.voltage - w.thrust.reduce((a, b) => a + b) * 40) / 5.94,
        i2cWriteBuffer(chip, data) {
            if (!bus(chip, data.length)) return -1010
            if (chip === 98) {
                let at = data[0] & 15
                reg[98] = at
                for (const v of data.slice(1)) pcaRegisters[at++] = v
                if (pcaRegisters[8] === 170) {
                    w.motors = [pcaRegisters[4], pcaRegisters[2], pcaRegisters[5], pcaRegisters[3]]
                }
                if (data.length === 5) {
                    w.writes++
                    w.maxGap = Math.max(w.maxGap, w.time - w.lastWrite)
                    w.lastWrite = w.time
                }
            } else {
                reg[chip] = data[0]
                if (chip === w.baro && data[0] === 0xE0) { measures = false; sample = 0x80000 }
                if (chip === w.baro && data[0] === 0xF4) measures = data[1] === 0x33
            }
            return 0
        },
        i2cReadBuffer(chip, size) {
            const out = new Buf(size)
            if (!bus(chip, size) || w.badReads?.(w.time)) return out
            if (chip === 98) out[0] = pcaRegisters[reg[98]]
            else if (chip === 104) {
                const g = 16384 * ((w.a ?? 0) / 981 + 1 + (w.h > 0 ? w.accError : 0)), f = (w.f + 1) / 57.3, r = (w.r - 2) / 57.3
                word(out, 0, -Math.sin(r) * g + noise() * 300)
                word(out, 2, -Math.sin(f) * g + noise() * 300)
                word(out, 4, Math.cos(f) * Math.cos(r) * g + noise() * 300 + 200)
                word(out, 8, -w.fr * 131 + w.bias[0] + noise() * 20 + noise() * w.shake)
                word(out, 10, w.rr * 131 + w.bias[1] + noise() * 20)
                word(out, 12, -w.yr * 131 + w.bias[2] + noise() * 20)
            }
            else if (chip === w.baro && reg[chip] === 0xD0) out[0] = w.baroId
            else if (chip === w.baro && reg[chip] === 0x88) FACTORY.forEach((v, i) => { out[i * 2] = v & 255; out[i * 2 + 1] = v >> 8 & 255 })
            else if (chip === w.baro && reg[chip] === 0xF7) {
                if (measures && w.time - sampledAt >= 23) {
                    sampledAt = w.time
                    const wind = w.h < 30 ? w.wash * w.thrust[0] : 0
                    sample = rawPressure(w.weather - w.h / 8.4 + wind + noise() * w.pressureNoise)
                }
                out.set([sample >> 12, sample >> 4 & 255, (sample & 15) << 4, 519888 >> 12, 519888 >> 4 & 255, (519888 & 15) << 4])
            }
            return out
        }
    }
    // Inverts the datasheet formula by bisection. A higher raw value is a lower pressure.
    function rawPressure(pascals) {
        let lo = 0, hi = 0xFFFFF
        while (hi - lo > 1) {
            const mid = (lo + hi) >> 1
            if (api.airbitHardware.toPascals(mid, 519888, FACTORY) > pascals) lo = mid; else hi = mid
        }
        return lo
    }
    const cost = () => { w.time += 0.005 }       // reading the clock takes a few µs
    const control = {
        millis: () => { cost(); return Math.floor(w.time) },
        micros: () => { cost(); return Math.floor(w.time * 1000 + (w.microsStart ?? 0)) & 0x3FFFFFFF },
        inBackground: f => fibers.push({ gen: f(), wake: w.time })
    }
    const basic = { pause, clearScreen: () => { w.cleared++; w.lights.clear() } }
    const led = { plot: (x, y) => w.lights.add(`${x},${y}`), unplot: (x, y) => w.lights.delete(`${x},${y}`) }
    const i2crr = { simulator: w.simulator, setI2CPins: () => { w.connects++ } }
    const enums = 'AirbitDirection,AirbitTurn,AirbitMotor,AirbitMeasurement,AirbitProblem'
    const names = { pins, control, basic, led, i2crr, DigitalPin: { P1: 1, P2: 2 }, AnalogPin: { P0: 0 }, NumberFormat: { Int16BE: 'Int16BE', Int16LE: 'Int16LE', UInt16LE: 'UInt16LE' } }
    const api = new Function(...Object.keys(names), `${code}; return { airbit, airbitPilot, airbitHardware, airbitScreen, ${enums} }`)(...Object.values(names))
    return { w, ...api, pause, advance }
}
