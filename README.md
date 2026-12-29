# Air:bit

[Česky](https://github.com/nothrow/Airbit_V2/blob/master/_locales/cs/README.md)

Blocks for the **Air:bit 2** drone by MakeKit, with a micro:bit **V2** on board.

There is a **pilot** inside the drone. The pilot keeps it level, many times per second.
Your program does not balance the drone, it only tells the pilot what to do.

**The pilot cannot see the height.** The board has nothing to measure it with, unless you
[add a sensor](#height-sensor). You decide the *thrust*:
the drone lifts at about 50 to 60 %, goes up with more and down with less. A person has to watch it
all the time and correct the thrust, so flying needs a remote control: a second micro:bit.

> **New and not flown yet.** Everything was tuned only on a computer model.
> Test without propellers first, then with the drone tied down.

## Program for the drone

```blocks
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
```

## Program for the remote control

This goes to a second micro:bit V2, in its own project. It does not need this extension.

```blocks
input.onButtonPressed(Button.A, function () {
    radio.sendString("down")
})
input.onButtonPressed(Button.B, function () {
    radio.sendString("up")
})
input.onButtonPressed(Button.AB, function () {
    radio.sendString("stop")
})
input.onLogoEvent(TouchButtonEvent.LongPressed, function () {
    radio.sendString("logo")
})
radio.setGroup(42)
basic.forever(function () {
    if (input.acceleration(Dimension.Y) < -300) {
        radio.sendString("forward")
    } else if (input.acceleration(Dimension.Y) > 300) {
        radio.sendString("backward")
    } else if (input.acceleration(Dimension.X) < -300) {
        radio.sendString("left")
    } else if (input.acceleration(Dimension.X) > 300) {
        radio.sendString("right")
    } else {
        radio.sendString("level")
    }
    basic.pause(100)
})
```

| Remote control | Drone |
| --- | --- |
| hold the logo | starts the motors, or lands when they run |
| B / A | 2 % more / less thrust |
| A+B | **stops the motors at once** |
| lean it | leans the same way |
| switched off or too far | stops the motors after 1 second |

## First flight

1. Take the propellers off. Try every row of the table above.
2. Put the propellers on and tie the drone to something heavy on the floor with a short string that cannot
   reach the propellers. Wear eye protection.
3. Put the drone on a level floor, connect the battery and do not touch it for 3 seconds.
4. Hold the logo. Press **B** slowly, again and again, until the drone lifts. Then press **A** once or twice.
5. Hold the logo to land. Land from about 1 meter or lower, while the drone is neither climbing nor falling.

## Rules worth knowing

* **`prepare drone` comes first.** Nothing else starts the motors without it. After a flip or a
  broken connection it has to be used again.
* **Blocks do not wait.** `turn` gives the order and the program goes on. Use
  `wait until drone is done` before the next order. Only that block and `prepare drone` (about
  2 seconds) take time, every other one is done within 15 ms.
* **Order does not matter otherwise.** An order that makes no sense now, like `turn` while the motors are off, does nothing.
* **The same thrust does not mean the same height.** As the battery runs down, the same thrust lifts less.
* **The drone does not know where it is.** It drifts even when level, and the turn slowly drifts too.
* **`land` is an estimate.** The pilot feels how much thrust carries the drone and slowly takes it away.
  A drone that was climbing goes on up for a while first.
* **The extension never uses the radio, buttons or sound**, and it uses the screen only after
  `show status on screen`. The remote control above is all in your program.

## Height sensor

With a **BMP280** or **BME280** barometer, the pilot can hold a height by itself and lands more softly.
Everything else works the same with and without it.

Disconnect the battery and USB, then connect the module to the big contacts of the drone's micro:bit:

| Module | micro:bit |
| --- | --- |
| VCC | 3V, **never the battery**: the chip survives only 3.6 V |
| GND | GND |
| SDA | P2 |
| SCL | P1 |
| CSB, if there is one | 3V |
| SDO, if there is one | GND |

Leave P0 alone, it measures the battery. Put the module in the middle of the drone, away from the
propellers, and cover it loosely with a piece of foam against wind and light.

Test it **without propellers**. This shows the air pressure in pascals, usually between 90000 and 105000.
0 means that the sensor does not answer. Lift the drone by 1 meter and the number drops by about 12.

```blocks
airbit.prepare()
basic.forever(function () {
    basic.showNumber(airbit.measure(AirbitMeasurement.Pressure))
})
```

Then you can use `take off to` and `change height by`. In the program for the drone above, replace
`set thrust to 40 %` with `take off to 80 cm`, and `change thrust by 2 %` with `change height by 10 cm`
(and -2 % with -10 cm).

* `change height by 0 cm` means "stay at this height". `set thrust` goes back to flying by thrust.
* Expect the height to wander by 10 to 30 cm. Wind from the propellers, opened doors and a warming sensor
  all change the pressure.
* The drone still drifts to the sides, so keep the remote control in your hand.
* If the sensor stops answering, the drone lands without it.

## Loops

Loops without a pause are fine as long as they contain an Air:bit block, because every
block lets the pilot work when it is time. This is safe:

```blocks
while (airbit.isFlying()) {
    serial.writeNumber(airbit.measure(AirbitMeasurement.Thrust))
}
```

A long loop with **no** pause and **no** Air:bit block stops everything on the micro:bit, the pilot too.
The motors then keep their last speed. If it ends, the pilot sees that it was blocked for more than
0.3 seconds and stops the motors. Add a `pause` to such loops.

## Status on the screen

| Screen | Meaning |
| --- | --- |
| small square | preparing, do not touch the drone |
| moving dot | tilt |
| right column | battery |
| empty battery | charge the battery |
| cross | another problem |

## Problems

| Number | Problem | What to do |
| --- | --- | --- |
| 0 | none | |
| 1 | drone not prepared | use `prepare drone` first |
| 2 | gyro not found | tighten the 5 screws under the micro:bit |
| 3 | motors not found | tighten the screws, use the battery and not only USB |
| 4 | barometer not found | the height blocks need a [sensor](#height-sensor), check its wires |
| 5 | moved while preparing | leave the drone still |
| 6 | not standing level | find a level floor |
| 7 | battery low | charge it |
| 8 | flipped over | check the propellers, then `prepare drone` |
| 9 | cannot take off | charge the battery, check that the propellers are on the right motors |
| 10 | pilot was blocked | add a pause to your loops, or check the screws |
| 11 | program went silent | no order came for too long, so the drone stopped or landed |
| 12 | only possible on the ground | land before `test motor` |

## What protects the drone

* It stops the motors when it flips over, or when the gyro or the motor driver stops answering (after about 50 ms).
* It lands when the battery is nearly empty, and does not start with a low battery.
* It lands when no order comes for 10 seconds.
* It never leans more than 15° and never uses more than 80 % thrust unless you allow it. **It does not know where the ceiling is.**
* `stop motors after 2 s without orders` adds protection for programs with a remote control.

**One thing it cannot do:** if the I2C wires between the boards get stuck, the micro:bit waits about
10 seconds inside its own system and the motors keep spinning meanwhile. The pilot then tries to free
the wires and stop the motors, at most three times. Extensions cannot shorten that wait. Disconnect the battery.

## Advanced blocks

* `test motor` spins one motor on the ground. Good for checking a new motor. Take the propellers off.
* `set highest thrust`, `set highest height`, `stop motors after … without orders`, `battery voltage`.

## Development

```
npm install
npm test            # flies the real code on a simulated board
npm run build       # built/binary.hex
npm run simulator
```

| File | Purpose |
| --- | --- |
| `airbit.ts` | the blocks |
| `pilot.ts` | balance, thrust, landing, protection |
| `hardware.ts` | I2C chips, the optional barometer and battery |
| `virtual.ts` | the drone in the MakeCode simulator |
| `screen.ts` | status on the screen |

Keep the dependencies in `pxt.json` as they are, even though radio and microphone are not used.
The command line build only works for combinations that MakeCode has already compiled.

Based on [MakeKit's extension](https://github.com/gomakekit/airbit_v2).

#### Metadata

* for PXT/microbit
<script src="https://makecode.com/gh-pages-embed.js"></script><script>makeCodeRender("{{ site.makecode.home_url }}", "{{ site.github.owner_name }}/{{ site.github.repository_name }}");</script>
