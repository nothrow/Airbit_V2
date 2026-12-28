/**
 * A simple virtual drone for the MakeCode simulator, so programs can be tried without
 * a real one. Internal. It is good enough to show what a program does, not for tuning.
 */
namespace airbitVirtual {
    const HOVER_SPEED = 140         // motor speed 0..255 at which the drone floats
    const GRAVITY = 981             // cm/s²
    const GROUND_PRESSURE = 101325

    let motors = [0, 0, 0, 0]
    let lastTime = -1
    let height = 0
    let climb = 0
    let push = 0                    // acceleration up in g, on top of gravity
    let forward = 0                 // degrees
    let right = 0
    let forwardRate = 0             // degrees per second
    let rightRate = 0
    let turnRate = 0
    let charge = 4100               // millivolts

    export function setMotors(frontLeft: number, frontRight: number, backLeft: number, backRight: number) {
        motors = [frontLeft, frontRight, backLeft, backRight]
    }

    // Moves the virtual drone from the last call until now.
    function update() {
        const now = control.millis()
        if (lastTime < 0) lastTime = now
        let remaining = Math.min(now - lastTime, 200)
        lastTime = now
        while (remaining > 0) {
            const ms = Math.min(remaining, 5)
            remaining -= ms
            step(ms / 1000)
        }
    }

    function step(dt: number) {
        const total = motors[0] + motors[1] + motors[2] + motors[3]
        forwardRate += ((motors[2] + motors[3] - motors[0] - motors[1]) * 20 - forwardRate * 4) * dt
        rightRate += ((motors[0] + motors[2] - motors[1] - motors[3]) * 20 - rightRate * 4) * dt
        turnRate += ((motors[1] + motors[2] - motors[0] - motors[3]) * 4 - turnRate * 2) * dt
        push = total / 4 / HOVER_SPEED - 1 - climb * 0.0005
        climb += push * GRAVITY * dt
        height += climb * dt
        forward += forwardRate * dt
        right += rightRate * dt
        if (height <= 0) {
            height = 0
            climb = push = 0
            forward = right = forwardRate = rightRate = turnRate = 0
        }
        charge = Math.max(charge - total * dt / 200, 3000)
    }

    export function readMotion() {
        update()
        const f = forward / 57.3
        const r = right / 57.3
        const units = 16384 * (1 + push)
        airbitHardware.setMotion(
            -Math.sin(r) * units,
            -Math.sin(f) * units,
            Math.cos(f) * Math.cos(r) * units,
            -forwardRate * 131,
            rightRate * 131,
            -turnRate * 131)
    }

    export function pressure(): number {
        return GROUND_PRESSURE - height * 0.12
    }

    export function battery(): number {
        return charge
    }
}
