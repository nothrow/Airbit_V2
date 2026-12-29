/**
 * The pilot: keeps the drone level, controls its thrust and watches for trouble.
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
        /** Adding thrust until the drone leaves the ground. Needs a barometer. */
        TakingOff,
        /** Holding the requested height. Needs a barometer. */
        Holding,
        /** Flying with the thrust the program asked for. */
        Flying,
        /** Going down with less and less thrust. */
        Landing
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

    // Thrust and landing. Units: percent, percent per cm/s, ...
    // Estimates that still need tuning on a real, tethered drone.
    const THRUST_SPEED = 50                 // percent per second
    const LANDING_SPEED = 20                // cm/s
    const LANDING_DAMPING = 0.4
    const LANDING_DECAY = 0.015             // part of the floating thrust taken away every second
    const FORGET_FLYING = 0.2               // part of the guessed speed forgotten every second
    const FORGET_LANDING = 0.2
    const LANDING_FLOOR = 0.7               // never less, the pilot needs thrust to keep balance
    const LANDING_CEILING = 0.98            // never more than this part of the floating thrust
    const LANDING_CEILING_DECAY = 0.006     // per second
    const STANDING_LIFT = 0.15              // g
    const LANDING_LIMIT = 30                // s

    // Height, only with a barometer. Units: percent of thrust per cm/s, ...
    // Estimates that still need tuning on a real, tethered drone.
    const CLIMB_P = 0.2
    const CLIMB_I = 0.12
    const HEIGHT_P = 1
    const MAX_CLIMB = 40                    // cm/s
    const MAX_DESCENT = 25                  // cm/s
    const CM_PER_PASCAL = 8.4
    const TAKE_OFF_START = 20               // percent
    const TAKE_OFF_RAMP = 18                // percent per second
    const PRESSURE_PERIOD = 30              // ms
    const BAROMETER_TIMEOUT = 500           // ms

    // Protection
    const FLIPPED_ANGLE = 70                // degrees
    const MAX_FAILURES = 6                  // steps in a row, about 50 ms
    const MAX_GAP = 300                     // ms without a step while the motors run
    const BATTERY_LOW = 3520                // mV on the ground
    const BATTERY_CRITICAL = 3200           // mV in flight
    const FORGOTTEN_AFTER = 10000           // ms without orders before the drone lands by itself
    const BATTERY_PERIOD = 100              // ms

    // ------------------------------------------------------------ What the pilot knows

    export let phase = Phase.Off
    export let problem = AirbitProblem.None
    export let forward = 0                  // degrees, nose down is positive
    export let right = 0                    // degrees, right side down is positive
    export let turned = 0                   // degrees since `prepare`, right is positive
    export let turnRate = 0                 // degrees per second
    export let thrust = 0                   // percent
    export let hasBarometer = false
    export let pressure = 0                 // Pa, smoothed, 0 without a barometer
    export let height = 0                   // cm above the place of take-off, 0 without a barometer
    export let battery = 0                  // mV, smoothed

    // ------------------------------------------------------------ What it aims for

    let wantedForward = 0
    let wantedRight = 0
    let wantedTurn = 0
    let wantedThrust = 0
    let maxThrust = 80
    let wantedHeight = 0
    let maxHeight = 150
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
    let hover = 0                           // percent that keeps the drone floating
    let lift = 1                            // push of the propellers in g, smoothed
    let push = 0                            // square of the thrust, smoothed the same way
    let climb = 0                           // cm/s, without a barometer just a rough guess
    let climbBias = 0                       // error of the accelerometer in cm/s², learned from the barometer
    let lastPressure = 0                    // ms, the last attempt
    let lastGoodPressure = 0                // ms
    let groundPressure = 0
    let holdBase = 0                        // percent, where the height control started
    let holdSum = 0                         // percent it has added since then
    let phaseTime = 0                       // seconds of taking off
    let liftTime = 0
    let fullThrustTime = 0
    let landingTime = 0                     // seconds
    let standingTime = 0
    let upsideDownTime = 0

    let offsetGyroX = 0
    let offsetGyroY = 0
    let offsetGyroZ = 0
    let offsetForward = 0
    let offsetRight = 0
    let oneG = 16384
    let forwardRate = 0
    let rightRate = 0

    let lastBattery = 0

    // ------------------------------------------------------------ Questions

    export function isAirborne(): boolean {
        return phase >= Phase.TakingOff
    }

    export function isPreparing(): boolean {
        return preparing
    }

    /** True once there is nothing left of the last command: thrust or height reached, turn finished, landed. */
    export function isDone(): boolean {
        switch (phase) {
            case Phase.Holding:
                return Math.abs(height - wantedHeight) < 10 && Math.abs(climb) < 15 && isTurnDone()
            case Phase.Flying:
                return thrust == wantedThrust && isTurnDone()
            case Phase.TakingOff:
            case Phase.Landing:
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
                if (!hasBarometer) pressure = 0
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
            const value = airbitHardware.readPressure()
            if (!isPressure(value)) return false
            sum += value
            basic.pause(PRESSURE_PERIOD)
        }
        groundPressure = pressure = sum / SAMPLES
        lastPressure = lastGoodPressure = control.millis()
        return true
    }

    function isPressure(value: number): boolean {
        return value > 30000 && value < 120000
    }

    function resetEstimates() {
        height = climb = climbBias = 0
        forward = right = turned = turnRate = 0
        forwardRate = rightRate = 0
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

    function startStabilising() {
        level()
        aimForward = aimRight = 0
        sumForward = sumRight = 0
        wantedTurn = aimTurn = turned
        thrust = hover = push = climb = height = 0
        lift = 1
    }

    /** Takes off to this height, or goes there when already flying. */
    export function takeOff(cm: number) {
        if (isAirborne()) {
            holdHeight(cm)
            return
        }
        if (!canStart() || !needBarometer()) return
        startStabilising()
        wantedHeight = limitHeight(cm)
        thrust = TAKE_OFF_START
        phase = Phase.TakingOff
        phaseTime = liftTime = 0
    }

    export function changeHeight(cm: number) {
        if (!isAirborne()) return
        const holding = phase == Phase.TakingOff || phase == Phase.Holding
        holdHeight((holding ? wantedHeight : height) + cm)
    }

    function holdHeight(cm: number) {
        if (!needBarometer()) return
        wantedHeight = limitHeight(cm)
        if (phase == Phase.Flying || phase == Phase.Landing) startHolding(hover)
    }

    // The height control starts from this thrust and corrects it as it goes.
    function startHolding(percent: number) {
        phase = Phase.Holding
        holdBase = percent
        holdSum = fullThrustTime = 0
    }

    function needBarometer(): boolean {
        if (!hasBarometer) problem = AirbitProblem.NoBarometer
        return hasBarometer
    }

    function limitHeight(cm: number): number {
        return Math.constrain(cm, 20, maxHeight)
    }

    export function setMaxHeight(cm: number) {
        maxHeight = Math.constrain(cm, 20, 500)
        wantedHeight = Math.min(wantedHeight, maxHeight)
    }

    /** Starts the motors if they are off. 0 stops them. */
    export function setThrust(percent: number) {
        percent = Math.constrain(percent, 0, maxThrust)
        if (percent == 0) {
            if (isAirborne()) stop()
            return
        }
        if (!isAirborne()) {
            if (!canStart()) return
            startStabilising()
        }
        wantedThrust = percent
        phase = Phase.Flying
    }

    export function changeThrust(percent: number) {
        // In other phases, wantedThrust is out of date.
        setThrust((phase == Phase.Flying ? wantedThrust : thrust) + percent)
    }

    export function setMaxThrust(percent: number) {
        maxThrust = Math.constrain(percent, 0, 100)
        wantedThrust = Math.min(wantedThrust, maxThrust)
    }

    export function land() {
        if (phase == Phase.Testing) stop()
        if (!isAirborne() || phase == Phase.Landing) return
        if (thrust < 20) {
            // Far too little to be in the air, and to learn anything about floating.
            stop()
            return
        }
        level()
        if (phase != Phase.Holding) startHolding(hover)
        phase = Phase.Landing
        landingTime = standingTime = 0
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
        updateLift(dt)
        if (hasBarometer) updateHeight(now, dt)
        updateBattery(now)
        checkSafety(now, dt)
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

    // In the air, the accelerometer feels exactly the push of the propellers: 1 g means that this
    // thrust carries the drone. That tells which thrust makes it float, and for a few seconds
    // also how fast it goes up or down.
    function updateLift(dt: number) {
        const f = (forward + offsetForward) / DEGREES
        const r = (right + offsetRight) / DEGREES
        const up = (airbitHardware.accZ * Math.cos(f) * Math.cos(r)
            - airbitHardware.accY * Math.sin(f)
            - airbitHardware.accX * Math.sin(r)) / oneG
        climb += ((up - 1) * GRAVITY - climbBias) * dt
        if (!isAirborne()) {
            if (!hasBarometer) climb = 0
            return
        }
        const part = dt / (0.3 + dt)
        lift += (up - lift) * part
        // The push grows with the square of the motor speed.
        push += (thrust * thrust - push) * part
        if (phase != Phase.Landing && lift > 0.3) {
            hover += (Math.min(Math.sqrt(push / lift), 100) - hover) * part
        }
        if (!hasBarometer) {
            // The sum drifts, so lean towards what the drone should be doing.
            climb += phase == Phase.Landing ? (-LANDING_SPEED - climb) * FORGET_LANDING * dt : -climb * FORGET_FLYING * dt
        }
    }

    // Combines the accelerometer (quick, drifts) with the barometer (slow, noisy, does not drift).
    function updateHeight(now: number, dt: number) {
        height += climb * dt
        if (now - lastPressure < PRESSURE_PERIOD) return
        lastPressure = now
        const value = airbitHardware.readPressure()
        if (isPressure(value)) {
            lastGoodPressure = now
            pressure += (value - pressure) * 0.1
            if (!isAirborne()) {
                // On the ground, follow the weather and learn the accelerometer's error.
                groundPressure += (value - groundPressure) * 0.05
            }
            const error = (isAirborne() ? (groundPressure - value) * CM_PER_PASCAL : 0) - height
            height += error * 0.08
            climb += error * 0.1
            climbBias -= error * 0.03
        } else if (now - lastGoodPressure > BAROMETER_TIMEOUT) {
            loseBarometer()
        }
    }

    function loseBarometer() {
        hasBarometer = false
        height = pressure = 0
        problem = AirbitProblem.NoBarometer
        if (phase == Phase.Landing) landingTime = standingTime = 0
        // Flying by thrust does not need it.
        else if (phase != Phase.Flying) land()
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
        if (isAirborne() && phase != Phase.Landing && now - lastCommand > FORGOTTEN_AFTER) {
            problem = AirbitProblem.ProgramSilent
            land()
        }
        if (!isAirborne()) return
        // A quick flip is too fast for the gyro, but then gravity points the wrong way.
        upsideDownTime = airbitHardware.accZ < 0 ? upsideDownTime + dt : 0
        if (Math.abs(forward) > FLIPPED_ANGLE || Math.abs(right) > FLIPPED_ANGLE || upsideDownTime > 0.2) {
            shutDown(AirbitProblem.Flipped)
            return
        }
        if (battery < BATTERY_CRITICAL && phase != Phase.Landing) {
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
            case Phase.Holding:
                holdClimb(Math.constrain((wantedHeight - height) * HEIGHT_P, -MAX_DESCENT, MAX_CLIMB), dt)
                fullThrustTime = thrust >= maxThrust ? fullThrustTime + dt : 0
                if (fullThrustTime > 3) {
                    problem = AirbitProblem.CannotTakeOff
                    land()
                }
                break
            case Phase.Flying:
                thrust = approach(thrust, wantedThrust, THRUST_SPEED * dt)
                break
            case Phase.Landing:
                landStep(dt)
                break
        }
        if (!isAirborne()) return               // just landed, or could not take off
        stabilise(dt)
    }

    function takeOffStep(dt: number) {
        phaseTime += dt
        thrust = Math.min(thrust + TAKE_OFF_RAMP * dt, maxThrust)
        liftTime = thrust > 30 && height > 8 && climb > 12 ? liftTime + dt : 0
        if (liftTime > 0.1) {
            startHolding(thrust)
        } else if (phaseTime > 6) {
            stop()
            problem = AirbitProblem.CannotTakeOff
        }
    }

    function holdClimb(wantedClimb: number, dt: number) {
        const error = wantedClimb - climb
        const wanted = holdBase + holdSum + error * CLIMB_P
        // Do not keep adding while the thrust is at its limit.
        if ((wanted < maxThrust || error < 0) && (wanted > TAKE_OFF_START || error > 0)) {
            holdSum += error * CLIMB_I * dt
        }
        thrust = Math.constrain(wanted, Math.min(TAKE_OFF_START, maxThrust), maxThrust)
    }

    function landStep(dt: number) {
        landingTime += dt
        if (hasBarometer) {
            holdClimb(-LANDING_SPEED, dt)
            // A barometer that never sees the ground is of no use.
            if (landingTime > LANDING_LIMIT) loseBarometer()
        } else {
            landBlindly()
        }
        // The drone is carried by more than its thrust: by the ground.
        const standing = lift - push / (hover * hover) > STANDING_LIFT
        standingTime = standing ? standingTime + dt : 0
        if (standingTime > 0.3 || landingTime > LANDING_LIMIT) stop()
    }

    // Slowly takes thrust away, with the accelerometer softening the descent.
    function landBlindly() {
        const softened = hover * (1 - landingTime * LANDING_DECAY) + (-LANDING_SPEED - climb) * LANDING_DAMPING
        // The guessed speed can be wrong, so softening must never be able to lift the drone.
        thrust = Math.constrain(softened, hover * LANDING_FLOOR, hover * (LANDING_CEILING - landingTime * LANDING_CEILING_DECAY))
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
