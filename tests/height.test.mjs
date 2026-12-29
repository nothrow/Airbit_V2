// The optional BMP280 or BME280 barometer and everything that needs it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createDrone, FACTORY } from './drone.mjs'

const near = (value, wanted, tolerance, what = 'value') =>
    assert.ok(Math.abs(value - wanted) <= tolerance, `${what}: ${value} is not ${wanted} ± ${tolerance}`)
function ready(options) {
    const d = createDrone({ baro: 118, ...options })
    d.airbit.prepare()
    d.pause(500)
    assert.equal(d.airbit.lastProblem(), 0)
    return d
}
function pass(d, ms) {      // time goes by, with an order now and then
    let lo = Infinity, hi = -Infinity, fastest = 0
    for (let t = 0; t < ms; t += 20) {
        if (t % 1000 === 0) d.airbitPilot.commandReceived()
        d.pause(20); lo = Math.min(lo, d.w.h); hi = Math.max(hi, d.w.h); fastest = Math.max(fastest, -d.w.v)
    }
    return { lo, hi, fastest }
}
function flying(options, height = 80) {
    const d = ready(options)
    d.airbit.takeOff(height)
    pass(d, 9000)
    assert.equal(d.airbit.lastProblem(), 0)
    return d
}
function land(d) {
    d.airbit.land()
    const { fastest, hi } = pass(d, 20000)
    assert.equal(d.airbit.isFlying(), false)
    assert.equal(d.w.h, 0)
    assert.deepEqual(d.w.motors, [0, 0, 0, 0])
    return { fastest, hi }
}

test('converts pressure like the datasheet', () => {
    near(createDrone().airbitHardware.toPascals(415148, 519888, FACTORY), 100653.27, 0.05)
})

test('finds both chips at both addresses, and nothing else', () => {
    for (const [baro, baroId, found] of [[118, 0x58, true], [119, 0x58, true], [118, 0x60, true], [118, 0x55, false], [0, 0, false]]) {
        const d = ready({ baro, baroId })
        assert.equal(d.airbitPilot.hasBarometer, found)
        near(d.airbit.measure(d.AirbitMeasurement.Pressure), found ? 101000 : 0, 5)
        assert.ok(d.w.time < 4000, `took ${d.w.time}`)
    }
})

test('pressure follows a drone lifted by hand', () => {
    const d = ready()
    d.w.weather -= 12; d.pause(2000)
    near(d.airbit.measure(d.AirbitMeasurement.Pressure), 100988, 3)
})

test('takes off, holds height and lands softly', () => {
    for (const options of [{ hoverAt: 120 }, {}, { hoverAt: 165 }, { wash: 3 }, { pressureNoise: 3 }, { accError: 0.02 }, { accError: -0.02 }, { vibration: 1.5 }, { lag: 0.09 }]) {
        const what = JSON.stringify(options)
        const d = ready(options)
        d.airbit.takeOff(80)
        const { hi: top } = pass(d, 9000)
        const { lo, hi } = pass(d, 15000)
        const { fastest } = land(d)
        assert.ok(top < 140, `overshoot to ${top} ${what}`)
        assert.ok(lo > 45 && hi < 115, `height ${lo}..${hi} ${what}`)
        assert.ok(fastest < 70, `landing at ${fastest} ${what}`)
        assert.equal(d.airbit.lastProblem(), 0)
    }
})

test('changes height and respects the limit', () => {
    const d = flying()
    d.airbit.changeHeight(40); d.airbit.waitUntilDone(8); pass(d, 2000)
    near(d.w.h, 120, 25)
    d.airbit.changeHeight(1000)
    assert.ok(pass(d, 12000).hi < 185)
    near(d.w.h, 150, 25)
    d.airbit.takeOff(60); pass(d, 8000)
    near(d.w.h, 60, 25)
    near(d.airbit.measure(d.AirbitMeasurement.Height), d.w.h, 20)
})

test('switches between thrust and height without a jump', () => {
    const d = flying()
    d.airbit.changeThrust(0); d.pause(300)
    near(d.airbit.measure(d.AirbitMeasurement.Thrust), 55, 8)
    const from = d.w.h
    d.airbit.changeHeight(0); pass(d, 6000)
    near(d.w.h, from, 30)
    d.airbit.land(); d.pause(700)
    d.airbit.takeOff(80); pass(d, 7000)
    near(d.w.h, 80, 25)
})

test('flying by thrust also lands softly with a barometer', () => {
    const d = ready()
    for (let t = 0; t < 8000; t += 100) { d.airbit.setThrust(Math.round(55 + (100 - d.w.h) * 0.08 - d.w.v * 0.12)); d.pause(95) }
    d.airbit.changeThrust(5); d.pause(1000)
    const from = d.w.h
    const { fastest, hi } = land(d)
    assert.ok(hi < from + 100, `went up from ${from} to ${hi}`)
    assert.ok(fastest < 90, `landing at ${fastest}`)
})

test('an opened door moves the drone, but not far', () => {
    for (const step of [4, -4]) {
        const d = flying()
        d.w.weather += step
        const { lo, hi } = pass(d, 10000)
        assert.ok(lo > 20 && hi < 140, `height ${lo}..${hi}`)
    }
})

test('losing the barometer lands the drone, or lets it fly by thrust', () => {
    const d = flying()
    d.w.baro = 0; d.pause(100); d.w.baro = 118; pass(d, 3000)
    assert.equal(d.airbit.lastProblem(), 0, 'a short dropout')
    d.w.baro = 0
    const { fastest } = pass(d, 25000)
    assert.equal(d.airbit.lastProblem(), d.AirbitProblem.NoBarometer)
    assert.equal(d.w.h, 0)
    assert.deepEqual(d.w.motors, [0, 0, 0, 0])
    assert.ok(fastest < 150, `falling at ${fastest}`)
    const e = flying()
    e.airbit.changeThrust(0); e.w.baro = 0; e.pause(1000)
    assert.equal(e.airbitPilot.phase, e.airbitPilot.Phase.Flying)
    assert.equal(e.airbit.lastProblem(), e.AirbitProblem.NoBarometer)
})

test('without a barometer the height blocks do nothing but report it', () => {
    const d = ready({ baro: 0 })
    d.airbit.takeOff(80); d.pause(1000)
    assert.equal(d.airbit.lastProblem(), d.AirbitProblem.NoBarometer)
    assert.deepEqual(d.w.motors, [0, 0, 0, 0])
    d.airbit.setThrust(55); d.pause(2000)
    assert.equal(d.airbit.lastProblem(), 0)
    d.airbit.changeHeight(20); d.pause(500)
    assert.equal(d.airbitPilot.phase, d.airbitPilot.Phase.Flying)
    assert.equal(d.airbit.measure(d.AirbitMeasurement.Height), 0)
})

test('gives up when the drone cannot lift', () => {
    const d = ready({ hoverAt: 300 })
    d.airbit.takeOff(80); d.pause(8000)
    assert.equal(d.airbit.lastProblem(), d.AirbitProblem.CannotTakeOff)
    assert.deepEqual(d.w.motors, [0, 0, 0, 0])
})

test('height blocks return quickly and are safe in a loop', () => {
    const d = flying()
    d.w.maxGap = 0
    for (const call of [() => d.airbit.takeOff(80), () => d.airbit.changeHeight(0), () => d.airbit.setMaxHeight(150)]) {
        const from = d.w.time
        while (d.w.time - from < 3000) {
            const start = d.w.time
            call(); assert.ok(d.w.time - start < 15); d.advance(0.02)
        }
    }
    assert.ok(d.w.maxGap < 25, `gap ${d.w.maxGap}`)
    near(d.w.h, 80, 30)
})

test('a forgotten drone lands by itself', () => {
    const d = flying()
    d.pause(30000)
    assert.equal(d.airbit.lastProblem(), d.AirbitProblem.ProgramSilent)
    assert.equal(d.w.h, 0)
})

test('the virtual drone holds height', () => {
    const d = ready({ simulator: true })
    d.airbit.takeOff(80); d.airbit.waitUntilDone(10); d.pause(3000)
    near(d.airbit.measure(d.AirbitMeasurement.Height), 80, 15)
    d.airbit.land(); d.airbit.waitUntilDone(20)
    assert.equal(d.airbit.isFlying(), false)
})
