// Flying with a remote control. Compiled only when the extension itself is built.
// The same program as in the README, with the program for the remote control.
radio.onReceivedString(function (order) {
    if (order == "level") {
        airbit.levelOut()
    } else if (order == "forward") {
        airbit.tilt(AirbitDirection.Forward, 5)
    } else if (order == "backward") {
        airbit.tilt(AirbitDirection.Backward, 5)
    } else if (order == "left") {
        airbit.tilt(AirbitDirection.Left, 5)
    } else if (order == "right") {
        airbit.tilt(AirbitDirection.Right, 5)
    } else if (order == "up") {
        airbit.changeThrust(2)
    } else if (order == "down") {
        airbit.changeThrust(-2)
    } else if (order == "logo") {
        if (airbit.isFlying()) {
            airbit.land()
        } else {
            airbit.setThrust(40)
        }
    } else {
        airbit.stopMotors()
    }
})
radio.setGroup(42)
airbit.showStatus(true)
airbit.stopWhenSilent(1)
airbit.prepare()
