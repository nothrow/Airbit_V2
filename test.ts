// A short flight. Compiled only when the extension itself is built.
input.onButtonPressed(Button.A, function () {
    basic.pause(3000)
    airbit.takeOff(50)
    airbit.waitUntilDone(8)
    airbit.turn(AirbitTurn.Left, 90)
    airbit.waitUntilDone(5)
    airbit.land()
})
input.onButtonPressed(Button.B, function () {
    airbit.stopMotors()
})
airbit.showStatus(true)
airbit.prepare()
