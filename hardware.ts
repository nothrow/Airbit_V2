/**
 * Talks to the chips on the Air:bit 2 board. Internal: use the blocks in `airbit` instead.
 *
 * Nothing here pauses, except `startMotion` and `startBarometer`, which only `prepare` calls.
 * Every function reports a failed transfer. A chip that does not answer fails within a
 * millisecond, but a bus whose wires are held low can block inside the micro:bit's own
 * I2C driver for about 10 seconds. That limit cannot be changed from an extension, so after
 * the first such block `stuck` is set and nothing touches the bus until `connect`.
 */
namespace airbitHardware {
    const MOTOR_CHIP = 98           // PCA9633
    const MOTION_CHIP = 104         // MPU-6500, or ICM-20602 with the same registers

    // Optional, not a part of the Air:bit 2 board.
    const BAROMETERS = [118, 119]   // BMP280 or BME280, the address depends on its SDO pin

    const MOTOR_OUTPUT_MODE = 5     // not inverted, totem pole
    const MOTOR_SPEEDS = 0xA2       // first speed register + auto-increment
    const MILLIVOLTS_PER_STEP = 5.94

    /** True in the MakeCode simulator, where a virtual drone answers instead of the chips. */
    export let simulated = false

    /** True after a transfer blocked. Every transfer then fails at once until `connect`. */
    export let stuck = false
    const STUCK_AFTER = 500         // ms

    // The simulator has no implementation of this native function, so only there does the
    // TypeScript body run.
    //% shim=i2crr::setI2CPins
    function connectBus(sda: DigitalPin, scl: DigitalPin): void {
        simulated = true
    }

    function write(chip: number, data: Buffer, keepBus = false): boolean {
        if (stuck) return false
        const start = control.millis()
        const ok = pins.i2cWriteBuffer(chip, data, keepBus) == 0
        stuck = control.millis() - start > STUCK_AFTER
        return ok && !stuck
    }

    // MakeCode does not report a failed read, it returns zeros. Callers must check the data.
    function read(chip: number, size: number): Buffer {
        if (stuck) return pins.createBuffer(size)
        const start = control.millis()
        const data = pins.i2cReadBuffer(chip, size)
        stuck = control.millis() - start > STUCK_AFTER
        return data
    }

    function send(chip: number, bytes: number[], keepBus = false): boolean {
        return write(chip, pins.createBufferFromArray(bytes), keepBus)
    }

    /** Connects to the board. Also frees a stuck bus, if that is possible at all. */
    export function connect() {
        stuck = false
        connectBus(DigitalPin.P2, DigitalPin.P1)
    }

    // ------------------------------------------------------------ Motors

    const speeds = pins.createBuffer(5)

    export function startMotors(): boolean {
        if (simulated) return true
        if (!send(MOTOR_CHIP, [0, 128])         // wake up
            || !send(MOTOR_CHIP, [1, MOTOR_OUTPUT_MODE])
            || !writeMotors(0, 0, 0, 0)
            || !send(MOTOR_CHIP, [8, 170])      // each motor has its own speed
            || !send(MOTOR_CHIP, [1], true)) {
            return false
        }
        return read(MOTOR_CHIP, 1)[0] == MOTOR_OUTPUT_MODE
    }

    /** Speeds are 0..255. All four change in one transfer. */
    export function writeMotors(frontLeft: number, frontRight: number, backLeft: number, backRight: number): boolean {
        if (simulated) {
            airbitVirtual.setMotors(frontLeft, frontRight, backLeft, backRight)
            return true
        }
        speeds[0] = MOTOR_SPEEDS
        speeds[1] = frontRight
        speeds[2] = backRight
        speeds[3] = frontLeft
        speeds[4] = backLeft
        return write(MOTOR_CHIP, speeds)
    }

    // ------------------------------------------------------------ Gyro and accelerometer

    const MOTION_DATA = pins.createBufferFromArray([59])

    // Raw values, valid after `readMotion` returned true.
    export let accX = 0
    export let accY = 0
    export let accZ = 0
    export let gyroX = 0
    export let gyroY = 0
    export let gyroZ = 0

    export function startMotion(): boolean {
        if (simulated) return true
        if (!send(MOTION_CHIP, [107, 0x80])) return false       // reset
        basic.pause(100)
        const ok = send(MOTION_CHIP, [107, 1])                  // clock from the gyro
            && send(MOTION_CHIP, [105, 7])                      // reset signal paths
            && send(MOTION_CHIP, [29, 5])                       // accelerometer filter 10 Hz
        basic.pause(100)
        return ok && readMotion()
    }

    export function readMotion(): boolean {
        if (simulated) {
            airbitVirtual.readMotion()
            return true
        }
        if (!write(MOTION_CHIP, MOTION_DATA, true)) return false
        const data = read(MOTION_CHIP, 14)
        const x = data.getNumber(NumberFormat.Int16BE, 0)
        const y = data.getNumber(NumberFormat.Int16BE, 2)
        const z = data.getNumber(NumberFormat.Int16BE, 4)
        // All zeros is a failed read, because gravity is always there.
        if (x == 0 && y == 0 && z == 0) return false
        setMotion(x, y, z,
            data.getNumber(NumberFormat.Int16BE, 8),
            data.getNumber(NumberFormat.Int16BE, 10),
            data.getNumber(NumberFormat.Int16BE, 12))
        return true
    }

    export function setMotion(ax: number, ay: number, az: number, gx: number, gy: number, gz: number) {
        accX = ax
        accY = ay
        accZ = az
        gyroX = gx
        gyroY = gy
        gyroZ = gz
    }

    // ------------------------------------------------------------ Barometer

    const PRESSURE_DATA = pins.createBufferFromArray([0xF7])
    let barometer = 0                       // address
    let factory: number[] = []              // T1..T3, P1..P9 of this very chip

    export function startBarometer(): boolean {
        if (simulated) return true
        for (const address of BAROMETERS) {
            if (startBarometerAt(address)) {
                barometer = address
                return true
            }
        }
        return false
    }

    function startBarometerAt(address: number): boolean {
        if (!send(address, [0xE0, 0xB6])) return false          // reset
        basic.pause(5)
        if (!send(address, [0xD0], true)) return false          // who are you?
        const id = read(address, 1)[0]
        if (id != 0x58 && id != 0x60) return false              // BMP280, BME280
        if (!send(address, [0x88], true)) return false
        const data = read(address, 24)
        factory = []
        for (let i = 0; i < 12; i++) {
            // The first temperature and the first pressure value have no sign.
            factory.push(data.getNumber(i == 0 || i == 3 ? NumberFormat.UInt16LE : NumberFormat.Int16LE, i * 2))
        }
        if (factory[0] == 0 || factory[3] == 0) return false
        // No filter, the pilot has its own. Measure all the time, each measurement takes 23 ms.
        if (!send(address, [0xF5, 0]) || !send(address, [0xF4, 0x33])) return false
        basic.pause(50)
        return true
    }

    /** The latest pressure in pascals, or 0 when the reading failed. */
    export function readPressure(): number {
        if (simulated) return airbitVirtual.pressure()
        if (!write(barometer, PRESSURE_DATA, true)) return 0
        const data = read(barometer, 6)
        const rawPressure = data[0] * 4096 + data[1] * 16 + (data[2] >> 4)
        const rawTemperature = data[3] * 4096 + data[4] * 16 + (data[5] >> 4)
        // 0 is a failed read, 0x80000 means that the chip has not measured anything.
        if (rawPressure == 0 || rawPressure == 0x80000) return 0
        return toPascals(rawPressure, rawTemperature, factory)
    }

    // The conversion from the BMP280 datasheet.
    export function toPascals(rawPressure: number, rawTemperature: number, f: number[]): number {
        const t = rawTemperature / 131072 - f[0] / 8192
        const fine = (rawTemperature / 16384 - f[0] / 1024) * f[1] + t * t * f[2]
        const a = fine / 2 - 64000
        const b = (a * a * f[8] / 32768 + a * f[7] * 2) / 4 + f[6] * 65536
        const c = (1 + (f[5] * a * a / 524288 + f[4] * a) / 524288 / 32768) * f[3]
        if (c == 0) return 0
        const p = (1048576 - rawPressure - b / 4096) * 6250 / c
        return p + (f[11] * p * p / 2147483648 + p * f[10] / 32768 + f[9]) / 16
    }

    // ------------------------------------------------------------ Battery

    export function readBattery(): number {
        return simulated ? airbitVirtual.battery() : pins.analogReadPin(AnalogPin.P0) * MILLIVOLTS_PER_STEP
    }
}
