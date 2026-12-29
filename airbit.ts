/** Directions for leaning the drone. */
enum AirbitDirection {
    //% block="forward"
    Forward,
    //% block="backward"
    Backward,
    //% block="left"
    Left,
    //% block="right"
    Right
}

/** Directions for turning the drone around. */
enum AirbitTurn {
    //% block="left"
    Left,
    //% block="right"
    Right
}

/** The four motors, seen from above with the micro:bit's USB connector pointing forward. */
enum AirbitMotor {
    //% block="front left"
    FrontLeft,
    //% block="front right"
    FrontRight,
    //% block="back left"
    BackLeft,
    //% block="back right"
    BackRight
}

/** What the drone can measure. */
enum AirbitMeasurement {
    //% block="thrust (\\%)"
    Thrust,
    //% block="height (cm)"
    Height,
    //% block="air pressure (Pa)"
    Pressure,
    //% block="tilt forward (°)"
    TiltForward,
    //% block="tilt right (°)"
    TiltRight,
    //% block="turned right (°)"
    Turned,
    //% block="turning speed (°/s)"
    TurnSpeed,
    //% block="acceleration x (mg)"
    AccelerationX,
    //% block="acceleration y (mg)"
    AccelerationY,
    //% block="acceleration z (mg)"
    AccelerationZ
}

/** What went wrong. The numbers are listed in the README and never change. */
enum AirbitProblem {
    //% block="none"
    None = 0,
    //% block="drone not prepared"
    NotPrepared = 1,
    //% block="gyro not found"
    GyroNotFound = 2,
    //% block="motors not found"
    MotorsNotFound = 3,
    //% block="barometer not found"
    NoBarometer = 4,
    //% block="moved while preparing"
    Moved = 5,
    //% block="not standing level"
    NotLevel = 6,
    //% block="battery low"
    BatteryLow = 7,
    //% block="flipped over"
    Flipped = 8,
    //% block="cannot take off"
    CannotTakeOff = 9,
    //% block="pilot was blocked"
    Blocked = 10,
    //% block="program went silent"
    ProgramSilent = 11,
    //% block="only possible on the ground"
    OnlyOnGround = 12
}

/**
 * Fly the Air:bit 2 drone. A pilot inside the drone keeps it level all by itself,
 * your program only says what to do.
 */
//% color=#0078D7 icon="\uf0fb" block="Air:bit" weight=95
//% groups='["Fly", "Height sensor", "Move", "Measure", "Battery", "Status", "Test", "Safety"]'
namespace airbit {

    // ------------------------------------------------------------ Fly

    /**
     * Wake up the drone and its pilot. Put the drone on a level floor and do not touch it.
     * Takes about 2 seconds and has to be used once before flying.
     */
    //% blockId=airbit_prepare block="prepare drone"
    //% group="Fly" weight=100
    export function prepare(): void {
        airbitPilot.commandReceived()
        airbitPilot.prepare()
    }

    /**
     * Set the power of all motors. The pilot keeps the drone level, but not at one height:
     * the drone lifts at about 50 to 60 percent, goes up with more and down with less.
     * Starts the motors when they are off, 0 stops them. The program continues right away.
     * @param percent motor power from 0 to 100, eg: 30
     */
    //% blockId=airbit_set_thrust block="set thrust to %percent \\%"
    //% percent.min=0 percent.max=100 percent.defl=30
    //% group="Fly" weight=90
    export function setThrust(percent: number): void {
        airbitPilot.commandReceived()
        airbitPilot.setThrust(percent)
        airbitPilot.breathe()
    }

    /**
     * Add thrust, or take some away with a negative number. The program continues right away.
     * @param change how much to add in percent, eg: 5
     */
    //% blockId=airbit_change_thrust block="change thrust by %change \\%"
    //% change.min=-20 change.max=20 change.defl=5
    //% group="Fly" weight=80
    export function changeThrust(change: number): void {
        airbitPilot.commandReceived()
        airbitPilot.changeThrust(change)
        airbitPilot.breathe()
    }

    /**
     * Go down slowly and stop the motors on the ground. The program continues right away.
     */
    //% blockId=airbit_land block="land"
    //% group="Fly" weight=70
    export function land(): void {
        airbitPilot.commandReceived()
        airbitPilot.land()
        airbitPilot.breathe()
    }

    /**
     * Stop all motors immediately. A flying drone will fall down!
     */
    //% blockId=airbit_stop_motors block="stop motors now"
    //% group="Fly" weight=60
    export function stopMotors(): void {
        airbitPilot.commandReceived()
        airbitPilot.stop()
        airbitPilot.breathe()
    }

    /**
     * Wait until the drone has reached its thrust or height, finished turning or landed.
     * Stops waiting after the given time or when there is a problem.
     * @param seconds the longest time to wait, eg: 5
     */
    //% blockId=airbit_wait block="wait until drone is done, at most %seconds s"
    //% seconds.min=0 seconds.max=30 seconds.defl=5
    //% group="Fly" weight=50
    export function waitUntilDone(seconds: number): void {
        const start = control.millis()
        do {
            airbitPilot.commandReceived()
            basic.pause(20)
        } while (!airbitPilot.isDone() && control.millis() - start < seconds * 1000)
    }

    // ------------------------------------------------------------ Height sensor

    /**
     * Take off and stay at a height above the floor, or go to that height when already flying.
     * Needs a BMP280 or BME280 barometer connected to the drone. The program continues right away.
     * @param height how high to fly in centimeters, eg: 80
     */
    //% blockId=airbit_take_off block="take off to %height cm"
    //% height.min=20 height.max=150 height.defl=80
    //% group="Height sensor" weight=100
    export function takeOff(height: number): void {
        airbitPilot.commandReceived()
        airbitPilot.takeOff(height)
        airbitPilot.breathe()
    }

    /**
     * Fly higher, or lower with a negative number, and stay there. 0 stays at this height.
     * Needs a barometer. The program continues right away.
     * @param change how much higher in centimeters, eg: 20
     */
    //% blockId=airbit_change_height block="change height by %change cm"
    //% change.min=-50 change.max=50 change.defl=20
    //% group="Height sensor" weight=90
    export function changeHeight(change: number): void {
        airbitPilot.commandReceived()
        airbitPilot.changeHeight(change)
        airbitPilot.breathe()
    }

    /**
     * The height blocks will not aim higher than this. It is 150 cm unless you change it.
     * Flying by thrust is not limited.
     * @param height the highest allowed height in centimeters, eg: 150
     */
    //% blockId=airbit_max_height block="set highest height to %height cm"
    //% height.min=20 height.max=500 height.defl=150
    //% group="Height sensor" weight=80 advanced=true
    export function setMaxHeight(height: number): void {
        airbitPilot.setMaxHeight(height)
        airbitPilot.breathe()
    }

    // ------------------------------------------------------------ Move

    /**
     * Lean to one side, which makes the drone fly that way until you level it again.
     * @param direction which way to lean
     * @param angle how much to lean in degrees, at most 15, eg: 5
     */
    //% blockId=airbit_tilt block="tilt %direction by %angle °"
    //% angle.min=0 angle.max=15 angle.defl=5
    //% group="Move" weight=100
    export function tilt(direction: AirbitDirection, angle: number): void {
        airbitPilot.commandReceived()
        switch (direction) {
            case AirbitDirection.Forward: airbitPilot.tilt(angle, 0); break
            case AirbitDirection.Backward: airbitPilot.tilt(-angle, 0); break
            case AirbitDirection.Left: airbitPilot.tilt(0, -angle); break
            case AirbitDirection.Right: airbitPilot.tilt(0, angle); break
        }
        airbitPilot.breathe()
    }

    /**
     * Stop leaning. The drone may keep drifting slowly, because it cannot see where it is.
     */
    //% blockId=airbit_level block="level out"
    //% group="Move" weight=90
    export function levelOut(): void {
        airbitPilot.commandReceived()
        airbitPilot.level()
        airbitPilot.breathe()
    }

    /**
     * Turn around on the spot. The program continues right away.
     * @param direction which way to turn
     * @param angle how far to turn in degrees, eg: 90
     */
    //% blockId=airbit_turn block="turn %direction by %angle °"
    //% angle.min=0 angle.max=360 angle.defl=90
    //% group="Move" weight=80
    export function turn(direction: AirbitTurn, angle: number): void {
        airbitPilot.commandReceived()
        airbitPilot.turn(direction == AirbitTurn.Left ? -angle : angle)
        airbitPilot.breathe()
    }

    // ------------------------------------------------------------ Measure

    /**
     * The last value the pilot measured. Height and pressure are 0 without a barometer. Turning is counted
     from the moment the drone was prepared.
     * @param what what to measure
     */
    //% blockId=airbit_measure block="drone %what"
    //% group="Measure" weight=100
    export function measure(what: AirbitMeasurement): number {
        airbitPilot.breathe()
        switch (what) {
            case AirbitMeasurement.Thrust: return Math.round(airbitPilot.thrust)
            case AirbitMeasurement.Height: return Math.round(airbitPilot.height)
            case AirbitMeasurement.Pressure: return Math.round(airbitPilot.pressure)
            case AirbitMeasurement.TiltForward: return Math.round(airbitPilot.forward)
            case AirbitMeasurement.TiltRight: return Math.round(airbitPilot.right)
            case AirbitMeasurement.Turned: return Math.round(airbitPilot.turned)
            case AirbitMeasurement.TurnSpeed: return Math.round(airbitPilot.turnRate)
            case AirbitMeasurement.AccelerationX: return airbitPilot.acceleration(airbitHardware.accX)
            case AirbitMeasurement.AccelerationY: return airbitPilot.acceleration(airbitHardware.accY)
            case AirbitMeasurement.AccelerationZ: return airbitPilot.acceleration(airbitHardware.accZ)
            default: return 0
        }
    }

    // ------------------------------------------------------------ Battery

    /**
     * How full the battery is, from 0 to 100. Drops while the motors run and recovers after landing.
     */
    //% blockId=airbit_battery_percent block="battery (\\%)"
    //% group="Battery" weight=100
    export function batteryPercent(): number {
        airbitPilot.breathe()
        return airbitPilot.batteryPercent()
    }

    /**
     * True when the battery should be charged. The drone will not start its motors with a low battery.
     */
    //% blockId=airbit_battery_low block="battery is low"
    //% group="Battery" weight=90
    export function isBatteryLow(): boolean {
        airbitPilot.breathe()
        return airbitPilot.isBatteryLow()
    }

    /**
     * Battery voltage in millivolts.
     */
    //% blockId=airbit_battery_voltage block="battery voltage (mV)"
    //% group="Battery" weight=80 advanced=true
    export function batteryVoltage(): number {
        airbitPilot.breathe()
        return Math.round(airbitPilot.battery)
    }

    // ------------------------------------------------------------ Status

    /**
     * Show the drone's status on the screen from now on: its tilt, battery and problems.
     * The extension never uses the screen without this block.
     * @param on true to show the status, false to give the screen back
     */
    //% blockId=airbit_show_status block="show status on screen %on"
    //% on.shadow="toggleOnOff" on.defl=true
    //% group="Status" weight=100
    export function showStatus(on: boolean): void {
        airbitScreen.show(on)
        airbitPilot.breathe()
    }

    /**
     * True when the drone is prepared and can start, or is flying.
     */
    //% blockId=airbit_is_ready block="drone is ready"
    //% group="Status" weight=90
    export function isReady(): boolean {
        airbitPilot.breathe()
        return airbitPilot.phase != airbitPilot.Phase.Off
    }

    /**
     * True from the moment thrust is set until the motors stop, even if the drone still stands on the ground.
     */
    //% blockId=airbit_is_flying block="drone is flying"
    //% group="Status" weight=80
    export function isFlying(): boolean {
        airbitPilot.breathe()
        return airbitPilot.isAirborne()
    }

    /**
     * Check what went wrong last. Forgotten after the next successful prepare or start.
     * @param problem the problem to check for
     */
    //% blockId=airbit_problem_is block="last problem is %problem"
    //% group="Status" weight=70
    export function lastProblemIs(problem: AirbitProblem): boolean {
        airbitPilot.breathe()
        return airbitPilot.problem == problem
    }

    /**
     * The last problem as a number, 0 when there is none. The README explains the numbers.
     */
    //% blockId=airbit_problem_number block="last problem number"
    //% group="Status" weight=60
    export function lastProblem(): number {
        airbitPilot.breathe()
        return airbitPilot.problem
    }

    // ------------------------------------------------------------ Advanced

    /**
     * Spin one motor to test it. Works only on the ground, and the pilot does not keep balance.
     * @param motor which motor
     * @param percent motor power from 0 to 100, eg: 10
     */
    //% blockId=airbit_test_motor block="test motor %motor at %percent \\%"
    //% percent.min=0 percent.max=100 percent.defl=10
    //% group="Test" weight=90 advanced=true
    export function testMotor(motor: AirbitMotor, percent: number): void {
        airbitPilot.commandReceived()
        airbitPilot.testMotor(motor, percent)
        airbitPilot.breathe()
    }

    /**
     * The drone will never use more thrust than this. It is 80 percent unless you change it.
     * @param percent the highest allowed thrust, eg: 80
     */
    //% blockId=airbit_max_thrust block="set highest thrust to %percent \\%"
    //% percent.min=0 percent.max=100 percent.defl=80
    //% group="Safety" weight=100 advanced=true
    export function setMaxThrust(percent: number): void {
        airbitPilot.setMaxThrust(percent)
        airbitPilot.breathe()
    }

    /**
     * Stop the motors when the program has not told the drone anything for a while.
     * Every block that gives the drone an order counts, blocks that only ask do not.
     * Even without this block, the drone lands by itself after 10 seconds without orders.
     * @param seconds how long to wait, 0 turns this off, eg: 2
     */
    //% blockId=airbit_stop_when_silent block="stop motors after %seconds s without orders"
    //% seconds.min=0 seconds.max=60 seconds.defl=2
    //% group="Safety" weight=90 advanced=true
    export function stopWhenSilent(seconds: number): void {
        airbitPilot.commandReceived()
        airbitPilot.setSilenceLimit(Math.max(seconds, 0) * 1000)
        airbitPilot.breathe()
    }
}
