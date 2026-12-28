import test from 'node:test'
import assert from 'node:assert/strict'
import { createDrone } from './drone.mjs'

const near = (value, wanted, tolerance, what = 'value') =>
    assert.ok(Math.abs(value - wanted) <= tolerance, `${what}: ${value} is not ${wanted} ± ${tolerance}`)

function ready(options) {
    const d = createDrone(options)
    d.airbit.prepare()
    d.pause(500)
    return d
}
function flying(options, height = 50) {
    const d = ready(options)
    d.airbit.takeOff(height)
    d.airbit.waitUntilDone(10)
    assert.equal(d.airbit.lastProblem(), 0)
    d.pause(3000)
    return d
}
function range(d, ms, get) {
    let lo = Infinity, hi = -Infinity
    for (let t = 0; t < ms; t += 20) { d.pause(20); lo = Math.min(lo, get()); hi = Math.max(hi, get()) }
    return [lo, hi]
}

test('prepare succeeds in under 3 s and leaves the motors off', () => {
    const d = createDrone()
    d.airbit.prepare()
    assert.ok(d.w.time < 3000, `took ${d.w.time} ms`)
    assert.ok(d.airbit.isReady())
    assert.deepEqual(d.w.motors, [0, 0, 0, 0])
})

test('takes off, holds height, lands and stops', () => {
    for (const hoverAt of [120, 140, 165]) {
        const d = ready({ hoverAt })
        d.airbit.takeOff(50)
        const [, top] = range(d, 8000, () => d.w.h)
        assert.ok(top < 95, `overshoot to ${top}`)
        const [lo, hi] = range(d, 15000, () => d.w.h)
        assert.ok(lo > 30 && hi < 70, `height ${lo}..${hi} at hover ${hoverAt}`)
        near(d.airbit.measure(d.AirbitMeasurement.Height), d.w.h, 15, 'reported height')
        d.airbit.land()
        d.airbit.waitUntilDone(15)
        assert.equal(d.airbit.isFlying(), false)
        assert.equal(d.w.h, 0)
        assert.deepEqual(d.w.motors, [0, 0, 0, 0])
        assert.equal(d.airbit.lastProblem(), 0)
    }
})

test('copes with propeller wash and a noisier barometer', () => {
    const d = ready({ wash: 3, pressureNoise: 2 })
    d.airbit.takeOff(60)
    d.pause(8000)
    const [lo, hi] = range(d, 10000, () => d.w.h)
    assert.ok(lo > 25 && hi < 95, `height ${lo}..${hi}`)
})

test('stays stable on drones that differ from the model', () => {
    for (const options of [{ lag: 0.03 }, { lag: 0.09 }, { agility: 0.5 }, { agility: 1.6 }, { vibration: 1.5 }]) {
        const d = ready(options)
        d.airbit.takeOff(50)
        d.pause(8000)
        const [lo, hi] = range(d, 10000, () => d.w.h)
        assert.ok(lo > 25 && hi < 80, `height ${lo}..${hi} with ${JSON.stringify(options)}`)
        const [left, right] = range(d, 3000, () => d.w.r)
        assert.ok(left > -6 && right < 6, `tilt ${left}..${right} with ${JSON.stringify(options)}`)
    }
})

test('changes height and respects the limit', () => {
    const d = flying()
    d.airbit.changeHeight(40)
    d.pause(6000)
    near(d.w.h, 90, 20, 'height')
    d.airbit.changeHeight(1000)
    const [, top] = range(d, 12000, () => d.w.h)
    assert.ok(top < 180, `reached ${top}`)
    near(d.w.h, 150, 20, 'height')
})

test('tilts the right way, at most 15 degrees, and levels out', () => {
    const cases = [['Forward', 'f', 1], ['Backward', 'f', -1], ['Left', 'r', -1], ['Right', 'r', 1]]
    for (const [name, axis, sign] of cases) {
        const d = flying()
        d.airbit.tilt(d.AirbitDirection[name], 10)
        d.pause(2500)
        near(d.w[axis], sign * 10, 4, name)
        d.airbit.tilt(d.AirbitDirection[name], 80)
        const [lo, hi] = range(d, 2500, () => d.w[axis])
        assert.ok(Math.max(-lo, hi) < 21, `${name} ${lo}..${hi}`)
        d.airbit.levelOut()
        d.pause(3000)
        near(d.w[axis], 0, 4, 'level')
        near(d.w.h, 50, 25, 'height')
    }
})

test('turns by the requested angle', () => {
    const d = flying()
    const start = d.w.y
    d.airbit.turn(d.AirbitTurn.Left, 90)
    d.airbit.waitUntilDone(6)
    d.pause(1000)
    near(d.w.y - start, -90, 8, 'turn')
    d.airbit.turn(d.AirbitTurn.Right, 180)
    d.airbit.waitUntilDone(8)
    d.pause(1000)
    near(d.w.y - start, 90, 8, 'turn')
})

test('recovers from a push', () => {
    const d = flying()
    d.w.f = 25; d.w.r = -20
    d.pause(3000)
    near(d.w.f, 0, 4); near(d.w.r, 0, 4)
    assert.ok(d.airbit.isFlying())
})

test('stop works at once, in every phase', () => {
    const d = flying()
    const before = d.w.time
    d.airbitPilot.stop()
    assert.ok(d.w.time - before < 2)
    assert.deepEqual(d.w.motors, [0, 0, 0, 0])
    d.pause(100)
    assert.deepEqual(d.w.motors, [0, 0, 0, 0])
})

test('blocks return quickly', () => {
    const d = flying()
    const calls = {
        takeOff: () => d.airbit.takeOff(50), changeHeight: () => d.airbit.changeHeight(0),
        tilt: () => d.airbit.tilt(0, 0), level: () => d.airbit.levelOut(), turn: () => d.airbit.turn(0, 0),
        measure: () => d.airbit.measure(0), battery: () => d.airbit.batteryPercent(), low: () => d.airbit.isBatteryLow(),
        voltage: () => d.airbit.batteryVoltage(), show: () => d.airbit.showStatus(true), ready: () => d.airbit.isReady(),
        flying: () => d.airbit.isFlying(), problem: () => d.airbit.lastProblem(), max: () => d.airbit.setMaxHeight(150),
        silent: () => d.airbit.stopWhenSilent(0), test: () => d.airbit.testMotor(0, 0), land: () => d.airbit.land(),
        stop: () => d.airbit.stopMotors()
    }
    for (const [name, call] of Object.entries(calls)) {
        for (let i = 0; i < 50; i++) {
            const start = d.w.time
            call()
            assert.ok(d.w.time - start < 15, `${name} took ${d.w.time - start} ms`)
        }
    }
})

test('a loop without a pause does not disturb the flight', () => {
    const d = flying()
    const steps = d.w.writes, start = d.w.time
    d.w.maxGap = 0
    let calls = 0
    while (d.w.time - start < 10000) { d.airbit.measure(d.AirbitMeasurement.Height); d.advance(0.02); calls++ }
    assert.ok(calls > 10000)
    assert.ok((d.w.writes - steps) / 10 > 80, `${(d.w.writes - steps) / 10} steps per second`)
    assert.ok(d.w.maxGap < 25, `gap ${d.w.maxGap}`)
    near(d.w.h, 50, 25, 'height'); near(d.w.f, 0, 5)
    // The same with an order.
    const t = d.w.time
    while (d.w.time - t < 5000) { d.airbit.changeHeight(0); d.advance(0.02) }
    near(d.w.h, 50, 25, 'height')
})

test('a loop that blocks everything ends with stopped motors', () => {
    const d = flying()
    d.advance(400)
    d.pause(50)
    assert.deepEqual(d.w.motors, [0, 0, 0, 0])
    assert.equal(d.airbit.lastProblem(), d.AirbitProblem.Blocked)
})

test('missing chips are reported', () => {
    for (const [part, problem] of [['gyro', 'GyroNotFound'], ['pca', 'MotorsNotFound']]) {
        const d = ready({ [part]: false })
        assert.equal(d.airbit.lastProblem(), d.AirbitProblem[problem])
        assert.equal(d.airbit.isReady(), false)
        d.airbit.takeOff(50); d.pause(500)
        assert.deepEqual(d.w.motors, [0, 0, 0, 0])
        assert.equal(d.airbit.lastProblem(), d.AirbitProblem[problem])
        assert.ok(d.w.time < 5000)
        d.w[part] = true
        d.airbit.prepare()
        assert.ok(d.airbit.isReady())
    }
})

test('without a barometer only thrust works', () => {
    const d = ready({ baro: false })
    assert.ok(d.airbit.isReady())
    d.airbit.takeOff(50); d.pause(1000)
    assert.equal(d.airbit.lastProblem(), d.AirbitProblem.NoBarometer)
    assert.equal(d.w.h, 0)
    d.airbit.setThrust(58); d.pause(1500)
    assert.ok(d.w.h > 5)
    d.airbit.setThrust(54)
    d.airbit.land(); d.airbit.waitUntilDone(25)
    assert.deepEqual(d.w.motors, [0, 0, 0, 0])
})

test('losing the gyro stops the motors, a short dropout does not', () => {
    const d = flying()
    d.w.gyro = false; d.pause(20); d.w.gyro = true
    d.pause(2000)
    assert.ok(d.airbit.isFlying())
    d.w.gyro = false
    const start = d.w.time
    while (d.w.motors.some(m => m)) { d.pause(4); assert.ok(d.w.time - start < 120) }
    assert.equal(d.airbit.lastProblem(), d.AirbitProblem.GyroNotFound)
    d.w.gyro = true; d.pause(500)
    assert.equal(d.airbit.isReady(), false)
})

test('failed reads that MakeCode hides are noticed', () => {
    const d = flying()
    const from = d.w.time
    d.w.badReads = t => t > from
    d.pause(200)
    assert.deepEqual(d.w.motors, [0, 0, 0, 0])
    assert.equal(d.airbit.lastProblem(), d.AirbitProblem.GyroNotFound)
})

test('losing the barometer in flight lands the drone', () => {
    const d = flying()
    d.w.baro = false
    d.pause(1500)
    assert.equal(d.airbit.lastProblem(), d.AirbitProblem.NoBarometer)
    const [, fastest] = range(d, 14000, () => -d.w.v)
    assert.equal(d.w.h, 0)
    assert.deepEqual(d.w.motors, [0, 0, 0, 0])
    assert.ok(fastest < 150, `falling at ${fastest}`)
})

test('motors that come back after a dropout are stopped', () => {
    const d = flying()
    d.w.pca = false; d.pause(300)
    assert.equal(d.airbit.lastProblem(), d.AirbitProblem.MotorsNotFound)
    assert.ok(d.w.motors[0] > 0)
    d.w.pca = true; d.pause(50)
    assert.deepEqual(d.w.motors, [0, 0, 0, 0])
})

test('a stuck bus is rescued or given up, never retried forever', () => {
    const d = flying()
    d.w.stuckMs = 11000; d.w.stuckUntil = d.w.time + 5000
    d.pause(100)
    assert.equal(d.airbit.lastProblem(), d.AirbitProblem.Blocked)
    assert.deepEqual(d.w.motors, [0, 0, 0, 0])
    const e = flying()
    e.w.stuckMs = 11000; e.w.stuckUntil = Infinity
    e.pause(100)
    const start = e.w.time
    e.pause(60000)
    assert.ok(e.w.time - start < 61000, `blocked for ${e.w.time - start - 60000} ms more`)
    assert.ok(e.w.connects <= 4)
})

test('a flipped drone stops and needs a new prepare', () => {
    const d = flying()
    d.w.h = 0; d.w.lying = 170; d.pause(500)
    assert.deepEqual(d.w.motors, [0, 0, 0, 0])
    assert.equal(d.airbit.lastProblem(), d.AirbitProblem.Flipped)
    d.airbit.takeOff(50); d.pause(300)
    assert.deepEqual(d.w.motors, [0, 0, 0, 0])
})

test('battery: no take-off when low, landing when critical', () => {
    const d = ready({ voltage: 3450 })
    d.airbit.takeOff(50); d.pause(500)
    assert.equal(d.airbit.lastProblem(), d.AirbitProblem.BatteryLow)
    assert.deepEqual(d.w.motors, [0, 0, 0, 0])
    const e = flying()
    e.w.voltage = 3300; e.pause(20000)
    assert.equal(e.w.h, 0)
    assert.deepEqual(e.w.motors, [0, 0, 0, 0])
    assert.equal(e.airbit.lastProblem(), e.AirbitProblem.BatteryLow)
})

test('gives up when the drone cannot lift', () => {
    const d = ready({ hoverAt: 300 })
    d.airbit.takeOff(50); d.pause(8000)
    assert.equal(d.airbit.lastProblem(), d.AirbitProblem.CannotTakeOff)
    assert.deepEqual(d.w.motors, [0, 0, 0, 0])
})

test('refuses to calibrate while moving', () => {
    const d = createDrone({ shake: 3000 })
    d.airbit.prepare()
    assert.equal(d.airbit.lastProblem(), d.AirbitProblem.Moved)
    assert.ok(d.w.time < 6000, `took ${d.w.time}`)
})

test('silence limit stops the motors only when the program is silent', () => {
    const d = flying()
    d.airbit.stopWhenSilent(2)
    for (let i = 0; i < 5; i++) { d.pause(1000); d.airbit.levelOut() }
    assert.ok(d.airbit.isFlying())
    for (let i = 0; i < 25; i++) { d.pause(100); d.airbit.measure(0) }
    assert.equal(d.airbit.lastProblem(), d.AirbitProblem.ProgramSilent)
    assert.deepEqual(d.w.motors, [0, 0, 0, 0])
})

test('motor test spins the right motor, only on the ground', () => {
    const d = ready()
    ;['FrontLeft', 'FrontRight', 'BackLeft', 'BackRight'].forEach((name, i) => {
        d.airbit.testMotor(d.AirbitMotor[name], 20); d.pause(50)
        assert.deepEqual(d.w.motors, [0, 0, 0, 0].map((_, j) => j === i ? 51 : 0))
        d.airbit.stopMotors()
    })
    const e = flying()
    e.airbit.testMotor(0, 0); e.pause(1000)
    assert.ok(e.airbit.isFlying())
    assert.equal(e.airbit.lastProblem(), e.AirbitProblem.OnlyOnGround)
})

test('screen is untouched until asked for', () => {
    const d = flying()
    assert.equal(d.w.cleared, 0); assert.equal(d.w.lights.size, 0)
    d.airbit.showStatus(true); d.pause(300)
    assert.ok(d.w.lights.size > 0)
    d.airbit.showStatus(false); d.pause(300)
    assert.equal(d.w.lights.size, 0)
})

test('the microsecond counter may wrap around in flight', () => {
    const d = flying({ microsStart: 0x3FFFFFFF - 9000000 })
    d.pause(5000)
    near(d.w.h, 50, 25, 'height')
    assert.ok(d.airbit.isFlying())
})

test('the virtual drone of the MakeCode simulator flies too', () => {
    const d = ready({ simulator: true })
    d.airbit.takeOff(50); d.airbit.waitUntilDone(10); d.pause(3000)
    near(d.airbit.measure(d.AirbitMeasurement.Height), 50, 12, 'height')
    d.airbit.turn(d.AirbitTurn.Right, 90); d.airbit.waitUntilDone(6); d.pause(500)
    near(d.airbit.measure(d.AirbitMeasurement.Turned), 90, 10, 'turned')
    d.airbit.land(); d.airbit.waitUntilDone(15)
    assert.equal(d.airbit.isFlying(), false)
    assert.equal(d.airbit.lastProblem(), 0)
})
