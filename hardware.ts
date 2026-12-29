/**
 * Talks to the chips on the Air:bit 2 board. Internal: use the blocks in `airbit` instead.
 *
 * Nothing here pauses, except `startMotion`, which only `prepare` calls.
 * Every function reports a failed transfer. A chip that does not answer fails within a
 * millisecond, but a bus whose wires are held low can block inside the micro:bit's own
 * I2C driver for about 10 seconds. That limit cannot be changed from an extension, so after
 * the first such block `stuck` is set and nothing touches the bus until `connect`.
 */
namespace airbitHardware {
    const MOTOR_CHIP = 98           // PCA9633
    const MOTION_CHIP = 104         // MPU-6500, or ICM-20602 with the same registers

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

    // ------------------------------------------------------------ Battery

    export function readBattery(): number {
        return simulated ? airbitVirtual.battery() : pins.analogReadPin(AnalogPin.P0) * MILLIVOLTS_PER_STEP
    }
}
