/**
 * Draws the drone's status on the micro:bit screen, only after `show(true)`. Internal.
 *
 * Left 4 columns: a dot that moves with the tilt. Right column: battery.
 * A cross means a problem, a small square means the drone is being prepared.
 */
namespace airbitScreen {
    const PERIOD = 100
    const CROSS = [17, 10, 4, 10, 17]
    const EMPTY_BATTERY = [14, 17, 17, 17, 31]
    const SQUARE = [0, 14, 10, 14, 0]
    const BLANK = [0, 0, 0, 0, 0]

    let visible = false
    let running = false
    let drawn = [0, 0, 0, 0, 0]

    export function show(on: boolean) {
        if (on == visible) return
        visible = on
        if (!on) {
            draw(BLANK)
            return
        }
        basic.clearScreen()
        drawn = [0, 0, 0, 0, 0]
        if (!running) {
            running = true
            control.inBackground(run)
        }
    }

    function run() {
        while (visible) {
            draw(picture())
            basic.pause(PERIOD)
        }
        running = false
    }

    /** Five rows from the top, the leftmost light is the highest bit. */
    export function picture(): number[] {
        if (airbitPilot.isPreparing()) return SQUARE
        if (airbitPilot.problem == AirbitProblem.BatteryLow) return EMPTY_BATTERY
        if (airbitPilot.problem != AirbitProblem.None) return CROSS
        if (airbitPilot.phase == airbitPilot.Phase.Off) return BLANK

        const rows = [0, 0, 0, 0, 0]
        const x = Math.constrain(Math.round(1.5 + airbitPilot.right / 8), 0, 3)
        const y = Math.constrain(Math.round(2 - airbitPilot.forward / 8), 0, 4)
        rows[y] = 16 >> x
        const bars = Math.ceil(airbitPilot.batteryPercent() / 20)
        for (let i = 0; i < bars; i++) {
            rows[4 - i] |= 1
        }
        return rows
    }

    // Touches only the lights that change, so nothing flickers and nothing waits.
    function draw(rows: number[]) {
        for (let y = 0; y < 5; y++) {
            const changed = rows[y] ^ drawn[y]
            for (let x = 0; x < 5; x++) {
                if (!(changed & (16 >> x))) continue
                if (rows[y] & (16 >> x)) {
                    led.plot(x, y)
                } else {
                    led.unplot(x, y)
                }
            }
            drawn[y] = rows[y]
        }
    }
}
