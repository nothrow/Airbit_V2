/**
 * The pilot: keeps the drone level, holds its height and watches for trouble.
 * Internal: use the blocks in `airbit` instead.
 *
 * One background loop runs `step` about 125 times per second. It is the only code that
 * talks to the hardware while the drone is running. Blocks just change what the pilot aims for.
 */
namespace airbitPilot {
    export enum Phase {
        /** `prepare` has not succeeded yet, or the drone was shut down after a serious problem. */
        Off,
        /** On the ground, motors stopped. */
        Ready,
        /** Single motors are being tested on the ground. */
        Testing,
        /** Adding thrust until the drone leaves the ground. */
        TakingOff,
        /** Holding the requested height. */
        Flying,
        /** Flying with a fixed thrust, without holding height. */
        Thrust,
        /** Going down at a steady speed. */
        Landing,
        /** Going down without a height reading. */
        BlindLanding,
        /** Touched down, slowing the motors. */
        Settling
    }

    const PERIOD = 8                        // ms between steps
    const DEGREES = 57.29578
    const GYRO_UNITS = 131                  // raw units per degree per second
    const GRAVITY = 981                     // cm/s²

    // Stabilisation. Units: motor speed (0..255) per degree, per degree per second, ...
    // Taken from MakeKit's code, which was tuned per loop of roughly 8 ms.
    const LEVEL_P = 0.9
    const LEVEL_I = 0.5
    const LEVEL_D = 0.12
    const LEVEL_I_RANGE = 5                 // degrees
    const LEVEL_I_LIMIT = 4
    const TURN_P = 5
    const TURN_D = 0.56
    const TURN_LIMIT = 50
    const TURN_SPEED = 60                   // degrees per second
    const TILT_SPEED = 40                   // degrees per second

    // Height. Units: percent of thrust per cm/s, ...
    // Estimates that still need tuning on a real, tethered drone.
    const CLIMB_P = 0.2
    const CLIMB_I = 0.12
    const HEIGHT_P = 1
    const MAX_CLIMB = 40                    // cm/s
    const MAX_DESCENT = 25                  // cm/s
    const LANDING_SPEED = 20                // cm/s
    const CM_PER_PASCAL = 8.4
    const THRUST_LIMIT = 90
    const TAKE_OFF_START = 20               // percent
    const TAKE_OFF_RAMP = 18                // percent per second

    // Protection
    const FLIPPED_ANGLE = 70                // degrees
    const MAX_FAILURES = 6                  // steps in a row, about 50 ms
    const MAX_GAP = 300                     // ms without a step while the motors run
    const BAROMETER_TIMEOUT = 500           // ms
    const BATTERY_LOW = 3520                // mV on the ground
    const BATTERY_CRITICAL = 3200           // mV in flight
    const BATTERY_PERIOD = 100              // ms

    // ------------------------------------------------------------ What the pilot knows

    export let phase = Phase.Off
    export let problem = AirbitProblem.None
    export let forward = 0                  // degrees, nose down is positive
    export let right = 0                    // degrees, right side down is positive
    export let turned = 0                   // degrees since `prepare`, right is positive
    export let turnRate = 0                 // degrees per second
    export let height = 0                   // cm above the place of take-off
    export let climb = 0                    // cm/s
    export let battery = 0                  // mV, smoothed
    export let hasBarometer = false

    // ------------------------------------------------------------ What it aims for

    let wantedForward = 0
    let wantedRight = 0
    let wantedTurn = 0
    let wantedHeight = 0
    let wantedThrust = 0
    export let maxHeight = 150
    let testSpeeds = [0, 0, 0, 0]           // front left, front right, back left, back right
    let silenceLimit = 0                    // ms, 0 = never
    let lastCommand = 0

    // ------------------------------------------------------------ Inner state

    let running = false
    let preparing = false
    let nextStep = 0
    let lastBreath = 0
    let lastStep = 0                        // µs
    let lastStepMs = 0
    let motionFailures = 0
    let motorFailures = 0
    let busRescues = 0
    let motorsStopped = true                // the chip confirmed speed 0

    let aimForward = 0                      // wanted values, approached gradually
    let aimRight = 0
    let aimTurn = 0
    let sumForward = 0
    let sumRight = 0
    let thrust = 0                          // percent
    let climbSum = 0                        // percent added to hover by the height control
    let hover = 0                           // percent that keeps the drone floating
    let phaseTime = 0                       // seconds in this phase
    let touchTime = 0                       // seconds the drone seems to stand on the ground
    let landingThrust = 0                   // percent when the landing started
    let liftTime = 0
    let fullThrustTime = 0
    let upsideDownTime = 0

    let offsetGyroX = 0
    let offsetGyroY = 0
    let offsetGyroZ = 0
    let offsetForward = 0
    let offsetRight = 0
    let oneG = 16384
    let forwardRate = 0
    let rightRate = 0

    let measuring = false
    let measureStart = 0
    let lastGoodPressure = 0                // ms
    let groundPressure = 0
    let climbBias = 0
    let lastBattery = 0

    // ------------------------------------------------------------ Questions

    export function isAirborne(): boolean {
        return phase >= Phase.TakingOff
    }

    export function isPreparing(): boolean {
        return preparing
    }

    /** True once there is nothing left of the last command: height reached, turn finished, landed. */
    export function isDone(): boolean {
        switch (phase) {
            case Phase.Flying:
                return Math.abs(height - wantedHeight) < 10 && Math.abs(climb) < 15 && isTurnDone()
            case Phase.Thrust:
                return isTurnDone()
            case Phase.TakingOff:
            case Phase.Landing:
            case Phase.BlindLanding:
            case Phase.Settling:
                return false
            default:
                return true
        }
    }

    function isTurnDone(): boolean {
        return Math.abs(turned - wantedTurn) < 5
            && Math.abs(forward - wantedForward) < 5
            && Math.abs(right - wantedRight) < 5
    }

    export function acceleration(raw: number): number {
        return Math.round(raw * 1000 / oneG)
    }

    export function batteryPercent(): number {
        return Math.round(Math.constrain((battery - 3400) / 8, 0, 100))
    }

    export function isBatteryLow(): boolean {
        return battery < (isAirborne() ? BATTERY_CRITICAL + 100 : BATTERY_LOW)
    }

    // ------------------------------------------------------------ Commands

    /**
     * Lets the pilot and the rest of the program run when a program loops without a pause.
     * Called by every block. Most calls return at once, the others pause for one tick.
     */
    export function breathe() {
        const now = control.millis()
        if (now - lastBreath >= PERIOD || (running && now >= nextStep)) {
            basic.pause(1)
            lastBreath = control.millis()
        }
    }

    export function commandReceived() {
        lastCommand = control.millis()
    }

    export function setSilenceLimit(ms: number) {
        silenceLimit = ms
    }

    /** Checks the chips and calibrates. Takes about 2 seconds, at most about 5. */
    export function prepare() {
        if (isAirborne() || preparing) return
        preparing = true
        stop()
        phase = Phase.Off
        problem = AirbitProblem.None
        problem = startAndCalibrate()
        if (problem == AirbitProblem.None) {
            phase = Phase.Ready
        }
        preparing = false
        if (!running && problem == AirbitProblem.None) {
            running = true
            control.inBackground(run)
        }
    }

    function startAndCalibrate(): AirbitProblem {
        airbitHardware.connect()
        basic.pause(50)
        if (!airbitHardware.startMotors()) return AirbitProblem.MotorsNotFound
        motorsStopped = true
        if (!airbitHardware.startMotion()) return AirbitProblem.GyroNotFound
        hasBarometer = airbitHardware.startBarometer()
        battery = airbitHardware.readBattery()

        for (let attempt = 0; attempt < 3; attempt++) {
            const result = calibrate()
            if (result != AirbitProblem.Moved) {
                if (result == AirbitProblem.None && hasBarometer) hasBarometer = measureGround()
                resetEstimates()
                return result
            }
        }
        return AirbitProblem.Moved
    }

    function calibrate(): AirbitProblem {
        const SAMPLES = 100
        let gx = 0
        let gy = 0
        let gz = 0
        let ax = 0
        let ay = 0
        let az = 0
        let lowest = 100000
        let highest = -100000
        for (let i = 0; i < SAMPLES; i++) {
            if (!airbitHardware.readMotion()) return AirbitProblem.GyroNotFound
            gx += airbitHardware.gyroX
            gy += airbitHardware.gyroY
            gz += airbitHardware.gyroZ
            ax += airbitHardware.accX
            ay += airbitHardware.accY
            az += airbitHardware.accZ
            const spin = airbitHardware.gyroX + airbitHardware.gyroY + airbitHardware.gyroZ
            lowest = Math.min(lowest, spin)
            highest = Math.max(highest, spin)
            basic.pause(5)
        }
        if (highest - lowest > 10 * GYRO_UNITS) return AirbitProblem.Moved
        offsetGyroX = gx / SAMPLES
        offsetGyroY = gy / SAMPLES
        offsetGyroZ = gz / SAMPLES
        offsetForward = -DEGREES * Math.atan2(ay, az)
        offsetRight = -DEGREES * Math.atan2(ax, az)
        oneG = Math.sqrt(ax * ax + ay * ay + az * az) / SAMPLES
        if (Math.abs(offsetForward) > 15 || Math.abs(offsetRight) > 15) return AirbitProblem.NotLevel
        return AirbitProblem.None
    }

    // One reading can be off by 10 cm, so the ground needs an average.
    function measureGround(): boolean {
        const SAMPLES = 12
        let sum = 0
        for (let i = 0; i < SAMPLES; i++) {
            if (!airbitHardware.startPressure()) return false
            basic.pause(26)
            const pressure = airbitHardware.readPressure()
            if (!isPressure(pressure)) return false
            sum += pressure
        }
        groundPressure = sum / SAMPLES
        lastGoodPressure = control.millis()
        return true
    }

    function isPressure(value: number): boolean {
        return value > 30000 && value < 120000
    }

    function resetEstimates() {
        forward = right = turned = turnRate = 0
        forwardRate = rightRate = 0
        height = climb = climbBias = 0
        measuring = false
        motionFailures = motorFailures = busRescues = 0
        lastStep = control.micros()
        lastStepMs = lastBattery = control.millis()
    }

    /** False, with `problem` set, when the drone must not start its motors. */
    function canStart(): boolean {
        if (phase == Phase.Off) {
            // Keep the original reason if there is one.
            if (problem == AirbitProblem.None) problem = AirbitProblem.NotPrepared
            return false
        }
        if (isBatteryLow()) {
            problem = AirbitProblem.BatteryLow
            return false
        }
        problem = AirbitProblem.None
        return true
    }

    function enter(next: Phase) {
        phase = next
        phaseTime = 0
        touchTime = liftTime = fullThrustTime = 0
        landingThrust = thrust
    }

    function startStabilising() {
        level()
        aimForward = aimRight = 0
        sumForward = sumRight = 0
        wantedTurn = aimTurn = turned
        thrust = TAKE_OFF_START
    }

    export function takeOff(cm: number) {
        if (isAirborne() || !canStart()) return
        if (!hasBarometer) {
            problem = AirbitProblem.NoBarometer
            return
        }
        startStabilising()
        height = climb = 0
        wantedHeight = limitHeight(cm)
        enter(Phase.TakingOff)
    }

    export function changeHeight(cm: number) {
        if (phase == Phase.TakingOff || phase == Phase.Flying) {
            wantedHeight = limitHeight(wantedHeight + cm)
        } else if (phase == Phase.Thrust) {
            if (!hasBarometer) {
                problem = AirbitProblem.NoBarometer
                return
            }
            floatAt(thrust)
            wantedHeight = limitHeight(height + cm)
            enter(Phase.Flying)
        }
    }

    // The height control starts from this thrust and corrects it as it goes.
    function floatAt(percent: number) {
        hover = percent
        climbSum = 0
    }

    function limitHeight(cm: number): number {
        return Math.constrain(cm, 20, maxHeight)
    }

    export function setMaxHeight(cm: number) {
        maxHeight = Math.constrain(cm, 20, 500)
        wantedHeight = Math.min(wantedHeight, maxHeight)
    }

    export function setThrust(percent: number) {
        percent = Math.constrain(percent, 0, 100)
        if (!isAirborne()) {
            if (percent == 0 || !canStart()) return
            startStabilising()
        } else if (percent == 0) {
            stop()
            return
        }
        wantedThrust = percent
        if (phase != Phase.Thrust) enter(Phase.Thrust)
    }

    export function land() {
        if (phase == Phase.Testing) stop()
        if (phase != Phase.TakingOff && phase != Phase.Thrust && phase != Phase.Flying) return
        if (phase != Phase.Flying) floatAt(thrust)
        level()
        enter(hasBarometer ? Phase.Landing : Phase.BlindLanding)
    }

    /** Stops the motors immediately, without waiting for the pilot's next step. */
    export function stop() {
        if (phase > Phase.Ready) phase = Phase.Ready
        thrust = 0
        wantedThrust = 0
        testSpeeds = [0, 0, 0, 0]
        motorsStopped = airbitHardware.writeMotors(0, 0, 0, 0)
    }

    function shutDown(reason: AirbitProblem) {
        stop()
        phase = Phase.Off
        problem = reason
    }

    export function tilt(degreesForward: number, degreesRight: number) {
        if (!isAirborne() || phase >= Phase.Landing) return
        wantedForward = Math.constrain(degreesForward, -15, 15)
        wantedRight = Math.constrain(degreesRight, -15, 15)
    }

    export function level() {
        wantedForward = 0
        wantedRight = 0
    }

    export function turn(degreesRight: number) {
        if (!isAirborne() || phase >= Phase.Landing) return
        wantedTurn += degreesRight
    }

    export function testMotor(index: number, percent: number) {
        if (isAirborne()) {
            problem = AirbitProblem.OnlyOnGround
            return
        }
        if (phase == Phase.Off) {
            if (problem == AirbitProblem.None) problem = AirbitProblem.NotPrepared
            return
        }
        testSpeeds[index] = Math.round(Math.constrain(percent, 0, 100) * 2.55)
        phase = Phase.Testing
    }

    // ------------------------------------------------------------ The loop

    function run() {
        nextStep = control.millis()
        while (true) {
            if (!preparing) step()
            const now = control.millis()
            nextStep = Math.max(nextStep + PERIOD, now + 1)
            basic.pause(nextStep - now)
        }
    }

    /** One pass of the pilot. Never pauses. */
    export function step() {
        const micros = control.micros()
        const now = control.millis()
        const gap = now - lastStepMs
        // The microsecond counter wraps around at 2^30.
        const dt = Math.min(((micros - lastStep) & 0x3FFFFFFF) / 1000000, 0.05)
        lastStep = micros
        lastStepMs = now

        if (airbitHardware.stuck) {
            rescueBus()
            return
        }
        if (gap > MAX_GAP && phase > Phase.Ready) {
            shutDown(AirbitProblem.Blocked)
        }
        if (!readMotion(dt)) {
            if (motionFailures >= MAX_FAILURES && phase != Phase.Off) {
                shutDown(AirbitProblem.GyroNotFound)
            }
            // Keep the last speeds during a short dropout, but keep trying to stop when stopped.
            if (phase <= Phase.Ready) stopMotors()
            return
        }
        updateHeight(now, dt)
        updateBattery(now)
        checkSafety(now, dt)
        phaseTime += dt
        fly(dt)
    }

    // The motors keep their last speed while the bus is stuck, so stopping them is worth
    // a few more long blocks. After that, give up and let the rest of the program run.
    function rescueBus() {
        phase = Phase.Off
        problem = AirbitProblem.Blocked
        if (busRescues >= 3) return
        busRescues++
        airbitHardware.connect()
        motorsStopped = airbitHardware.writeMotors(0, 0, 0, 0)
    }

    function readMotion(dt: number): boolean {
        if (!airbitHardware.readMotion()) {
            motionFailures++
            return false
        }
        motionFailures = 0
        forwardRate = (offsetGyroX - airbitHardware.gyroX) / GYRO_UNITS
        rightRate = (airbitHardware.gyroY - offsetGyroY) / GYRO_UNITS
        turnRate = (offsetGyroZ - airbitHardware.gyroZ) / GYRO_UNITS

        // The gyro is quick but drifts, the accelerometer is slow but knows where down is.
        const trust = dt / (0.8 + dt)
        const accForward = -DEGREES * Math.atan2(airbitHardware.accY, airbitHardware.accZ) - offsetForward
        const accRight = -DEGREES * Math.atan2(airbitHardware.accX, airbitHardware.accZ) - offsetRight
        forward += forwardRate * dt
        forward += (accForward - forward) * trust
        right += rightRate * dt
        right += (accRight - right) * trust
        turned += turnRate * dt
        return true
    }

    // Combines the accelerometer (quick, drifts) with the barometer (slow, noisy, does not drift).
    function updateHeight(now: number, dt: number) {
        const f = (forward + offsetForward) / DEGREES
        const r = (right + offsetRight) / DEGREES
        const up = (airbitHardware.accZ * Math.cos(f) * Math.cos(r)
            - airbitHardware.accY * Math.sin(f)
            - airbitHardware.accX * Math.sin(r)) / oneG
        climb += ((up - 1) * GRAVITY - climbBias) * dt
        if (!hasBarometer) {
            // Nothing corrects the drift now, so lean towards what the drone should be doing.
            climb += ((phase == Phase.BlindLanding ? -LANDING_SPEED : 0) - climb) * 0.5 * dt
            height = 0
            return
        }
        height += climb * dt

        if (!measuring) {
            measuring = airbitHardware.startPressure()
            if (measuring) measureStart = now
        } else if (now - measureStart >= 26) {
            measuring = false
            const pressure = airbitHardware.readPressure()
            if (isPressure(pressure)) {
                lastGoodPressure = now
                if (isAirborne()) {
                    correctHeight((groundPressure - pressure) * CM_PER_PASCAL)
                } else {
                    // On the ground, follow the weather and learn the accelerometer's error.
                    groundPressure += (pressure - groundPressure) * 0.05
                    correctHeight(0)
                }
            }
        }
        if (now - lastGoodPressure > BAROMETER_TIMEOUT) {
            loseBarometer()
        }
    }

    // Runs about 30 times per second.
    function correctHeight(measured: number) {
        const error = measured - height
        height += error * 0.08
        climb += error * 0.1
        climbBias -= error * 0.03
    }

    function loseBarometer() {
        hasBarometer = false
        problem = AirbitProblem.NoBarometer
        if (phase == Phase.Flying || phase == Phase.Landing) floatAt(hover + climbSum)
        else if (phase == Phase.TakingOff) floatAt(thrust)
        else return
        level()
        enter(Phase.BlindLanding)
    }

    function updateBattery(now: number) {
        if (now - lastBattery < BATTERY_PERIOD) return
        lastBattery = now
        battery += (airbitHardware.readBattery() - battery) * 0.05     // settles in about 2 s
    }

    function checkSafety(now: number, dt: number) {
        if (phase <= Phase.Ready) return
        if (silenceLimit > 0 && now - lastCommand > silenceLimit) {
            stop()
            problem = AirbitProblem.ProgramSilent
            return
        }
        if (!isAirborne()) return
        // A quick flip is too fast for the gyro, but then gravity points the wrong way.
        upsideDownTime = airbitHardware.accZ < 0 ? upsideDownTime + dt : 0
        if (Math.abs(forward) > FLIPPED_ANGLE || Math.abs(right) > FLIPPED_ANGLE || upsideDownTime > 0.2) {
            shutDown(AirbitProblem.Flipped)
            return
        }
        if (battery < BATTERY_CRITICAL && phase < Phase.Landing) {
            problem = AirbitProblem.BatteryLow
            land()
        }
    }

    function fly(dt: number) {
        switch (phase) {
            case Phase.Off:
            case Phase.Ready:
                stopMotors()
                return
            case Phase.Testing:
                write(testSpeeds[0], testSpeeds[1], testSpeeds[2], testSpeeds[3])
                return
            case Phase.TakingOff:
                takeOffStep(dt)
                break
            case Phase.Flying:
                holdClimb(Math.constrain((wantedHeight - height) * HEIGHT_P, -MAX_DESCENT, MAX_CLIMB), dt)
                fullThrustTime = thrust >= THRUST_LIMIT ? fullThrustTime + dt : 0
                if (fullThrustTime > 3) {
                    problem = AirbitProblem.CannotTakeOff
                    land()
                }
                break
            case Phase.Thrust:
                // At most 100 % per second, so that a typo does not kick the drone up.
                thrust = approach(thrust, wantedThrust, 100 * dt)
                break
            case Phase.Landing:
                holdClimb(-LANDING_SPEED, dt)
                if (hasTouchedDown(dt) || phaseTime > 30) enter(Phase.Settling)
                break
            case Phase.BlindLanding:
                // Less and less thrust, with the accelerometer softening the descent.
                thrust = hover * (1 - phaseTime * 0.015) + (-LANDING_SPEED - climb) * CLIMB_P
                if (phaseTime > 10) enter(Phase.Settling)
                break
            case Phase.Settling:
                thrust -= 60 * dt
                break
        }
        if (phase <= Phase.Ready) return        // the take-off was given up
        if (phase == Phase.Settling && thrust <= TAKE_OFF_START) {
            stop()
            return
        }
        stabilise(dt)
    }

    // Standing on the ground: low, or with too little thrust to float, and yet not descending.
    function hasTouchedDown(dt: number): boolean {
        const standing = Math.abs(climb) < 10 && (height < 15 || thrust < landingThrust - 5)
        touchTime = standing && phaseTime > 0.5 ? touchTime + dt : 0
        return touchTime > 0.3
    }

    function takeOffStep(dt: number) {
        thrust = Math.min(thrust + TAKE_OFF_RAMP * dt, THRUST_LIMIT)
        liftTime = thrust > 30 && height > 8 && climb > 12 ? liftTime + dt : 0
        if (liftTime > 0.1) {
            floatAt(thrust)
            enter(Phase.Flying)
        } else if (phaseTime > 6) {
            stop()
            problem = AirbitProblem.CannotTakeOff
        }
    }

    function holdClimb(wantedClimb: number, dt: number) {
        const error = wantedClimb - climb
        const wanted = hover + climbSum + error * CLIMB_P
        // Do not keep adding while the thrust is at its limit.
        if ((wanted < THRUST_LIMIT || error < 0) && (wanted > TAKE_OFF_START || error > 0)) {
            climbSum += error * CLIMB_I * dt
        }
        thrust = Math.constrain(wanted, TAKE_OFF_START, THRUST_LIMIT)
    }

    function approach(value: number, target: number, most: number): number {
        return value + Math.constrain(target - value, -most, most)
    }

    function stabilise(dt: number) {
        aimForward = approach(aimForward, wantedForward, TILT_SPEED * dt)
        aimRight = approach(aimRight, wantedRight, TILT_SPEED * dt)
        const oldAimTurn = aimTurn
        aimTurn = approach(aimTurn, wantedTurn, TURN_SPEED * dt)
        const aimTurnRate = dt > 0 ? (aimTurn - oldAimTurn) / dt : 0

        const errorForward = aimForward - forward
        const errorRight = aimRight - right
        if (thrust > 50) {
            if (Math.abs(errorForward) < LEVEL_I_RANGE) {
                sumForward = Math.constrain(sumForward + errorForward * LEVEL_I * dt, -LEVEL_I_LIMIT, LEVEL_I_LIMIT)
            }
            if (Math.abs(errorRight) < LEVEL_I_RANGE) {
                sumRight = Math.constrain(sumRight + errorRight * LEVEL_I * dt, -LEVEL_I_LIMIT, LEVEL_I_LIMIT)
            }
        }
        const f = errorForward * LEVEL_P + sumForward - forwardRate * LEVEL_D
        const r = errorRight * LEVEL_P + sumRight - rightRate * LEVEL_D
        const t = Math.constrain((aimTurn - turned) * TURN_P + (aimTurnRate - turnRate) * TURN_D, -TURN_LIMIT, TURN_LIMIT)

        const frontLeft = r - f - t
        const frontRight = -r - f + t
        const backLeft = r + f + t
        const backRight = -r + f - t
        // Near full thrust, slow the others down rather than lose balance.
        const highest = Math.max(Math.max(frontLeft, frontRight), Math.max(backLeft, backRight))
        const base = Math.min(thrust * 2.55, 255 - highest)
        write(toSpeed(base + frontLeft), toSpeed(base + frontRight), toSpeed(base + backLeft), toSpeed(base + backRight))
    }

    function toSpeed(value: number): number {
        return Math.constrain(Math.round(value), 0, 255)
    }

    function write(frontLeft: number, frontRight: number, backLeft: number, backRight: number) {
        motorsStopped = false
        if (airbitHardware.writeMotors(frontLeft, frontRight, backLeft, backRight)) {
            motorFailures = 0
        } else if (++motorFailures >= MAX_FAILURES) {
            shutDown(AirbitProblem.MotorsNotFound)
        }
    }

    // Repeats the stop until the chip confirms it, then leaves the bus alone.
    function stopMotors() {
        if (!motorsStopped) motorsStopped = airbitHardware.writeMotors(0, 0, 0, 0)
    }
}
