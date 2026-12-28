# Air:bit

[Česky](https://github.com/nothrow/Airbit_V2/blob/master/_locales/cs/README.md)

Blocks for the **Air:bit 2** drone by MakeKit, with a micro:bit **V2** on board.

There is a **pilot** inside the drone. The pilot keeps it level and at the right height, many times
per second. Your program does not fly the drone, it only tells the pilot what to do.

> **New and not flown yet.** The height control was tuned only on a computer model.
> Test without propellers first, then with the drone tied down.

## First flight

```blocks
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
```

1. Put the drone on a level floor, connect the battery and do not touch it for 3 seconds.
2. Press **A** and step back. The drone takes off, turns and lands.
3. **B** stops the motors at once. Do not reach between spinning propellers for it.

## Rules worth knowing

* **`prepare drone` comes first.** Nothing else starts the motors without it. After a flip or a
  broken connection it has to be used again.
* **Blocks do not wait.** `take off` gives the order and the program goes on. Use
  `wait until drone is done` before the next order. Only that block and `prepare drone` (about
  2 seconds) take time, every other one is done within 15 ms.
* **Order does not matter otherwise.** An order that makes no sense now, like `turn` on the ground, does nothing.
* **The drone does not know where it is.** It drifts even when level, so "fly 1 meter" is not
  possible. The height is only accurate to about 10 or 20 cm, and the turn slowly drifts too.
* **It does not listen to a remote control.** The extension never uses the radio, buttons or sound,
  and it uses the screen only after `show status on screen`. A remote control is up to your program.

## Loops

Loops without a pause are fine as long as they contain an Air:bit block, because every
block lets the pilot work when it is time. This is safe:

```blocks
while (airbit.isFlying()) {
    serial.writeNumber(airbit.measure(AirbitMeasurement.Height))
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
| 4 | barometer not found | the height blocks cannot work, `set thrust` still can |
| 5 | moved while preparing | leave the drone still |
| 6 | not standing level | find a level floor |
| 7 | battery low | charge it |
| 8 | flipped over | check the propellers, then `prepare drone` |
| 9 | cannot take off | charge the battery, check that the propellers are on the right motors |
| 10 | pilot was blocked | add a pause to your loops, or check the screws |
| 11 | program went silent | `stop motors after … without orders` did its job |
| 12 | only possible on the ground | land before `test motor` |

## What protects the drone

* It stops the motors when it flips over, or when the gyro or the motor driver stops answering (after about 50 ms).
* It lands when the barometer stops answering or the battery is nearly empty, and does not take off with a low battery.
* It never leans more than 15° and does not aim higher than 150 cm unless you allow it.
* `stop motors after 2 s without orders` adds protection for programs with a remote control.

**One thing it cannot do:** if the I2C wires between the boards get stuck, the micro:bit waits about
10 seconds inside its own system and the motors keep spinning meanwhile. The pilot then tries to free
the wires and stop the motors, at most three times. Extensions cannot shorten that wait. Disconnect the battery.

## Advanced blocks

* `set thrust` flies with a fixed power instead of a fixed height. 50 to 60 % lifts the drone.
* `test motor` spins one motor on the ground. Good for checking a new motor. Take the propellers off.
* `set highest height`, `stop motors after … without orders`, `battery voltage`.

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
| `pilot.ts` | balance, height, protection |
| `hardware.ts` | I2C chips and battery |
| `virtual.ts` | the drone in the MakeCode simulator |
| `screen.ts` | status on the screen |

Keep the dependencies in `pxt.json` as they are, even though radio and microphone are not used.
The command line build only works for combinations that MakeCode has already compiled.

Based on [MakeKit's extension](https://github.com/gomakekit/airbit_v2).

#### Metadata

* for PXT/microbit
<script src="https://makecode.com/gh-pages-embed.js"></script><script>makeCodeRender("{{ site.makecode.home_url }}", "{{ site.github.owner_name }}/{{ site.github.repository_name }}");</script>
