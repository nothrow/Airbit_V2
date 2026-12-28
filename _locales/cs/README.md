# Air:bit

[English](https://github.com/nothrow/Airbit_V2/blob/master/README.md)

Bloky pro dron **Air:bit 2** od MakeKit s micro:bitem **V2**.

V dronu sedí **pilot**. Mnohokrát za sekundu hlídá, aby byl dron rovně a ve správné výšce.
Tvůj program dron neřídí, jen pilotovi říká, co má dělat.

> **Novinka, která ještě neletěla.** Držení výšky je naladěné jen na počítačovém modelu.
> Nejdřív zkoušej bez vrtulí a potom s přivázaným dronem.

## První let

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

1. Postav dron na rovnou zem, připoj baterii a 3 sekundy s ním nehýbej.
2. Zmáčkni **A** a odstup. Dron vzlétne, otočí se a přistane.
3. **B** motory hned vypne. Nesahej na něj ale mezi točící se vrtule.

## Co je dobré vědět

* **Nejdřív `připrav dron`.** Bez něj se motory neroztočí. Po převrácení nebo výpadku spojení
  se musí použít znovu.
* **Bloky nečekají.** `vzlétni` dá příkaz a program jde dál. Před dalším příkazem proto použij
  `počkej, až to dron dokončí`. Čas zabere jen tenhle blok a `připrav dron` (asi 2 sekundy),
  každý jiný je hotový do 15 ms.
* **Jinak na pořadí nezáleží.** Příkaz, který zrovna nedává smysl, třeba `otoč se` na zemi, neudělá nic.
* **Dron neví, kde je.** I narovnaný pomalu ujíždí, takže „leť 1 metr“ nejde. Výška je přesná
  asi na 10 až 20 cm a časem ujíždí i otočení.
* **Neposlouchá ovladač.** Rozšíření nikdy nepoužívá rádio, tlačítka ani zvuk a displej jen po
  bloku `zobrazuj stav na displeji`. Dálkové ovládání si napíšeš ve svém programu.

## Smyčky

Smyčka bez pauzy nevadí, když je v ní nějaký blok Air:bit. Každý z nich totiž pustí pilota
ke slovu, když je na řadě. Tohle je v pořádku:

```blocks
while (airbit.isFlying()) {
    serial.writeNumber(airbit.measure(AirbitMeasurement.Height))
}
```

Dlouhá smyčka **bez** pauzy a **bez** bloku Air:bit zastaví na micro:bitu všechno, i pilota.
Motory pak drží poslední rychlost. Když smyčka skončí, pilot pozná, že byl zablokovaný déle než
0,3 sekundy, a motory vypne. Do takové smyčky přidej `čekat`.

## Stav na displeji

| Displej | Co znamená |
| --- | --- |
| malý čtverec | dron se připravuje, nehýbej s ním |
| tečka, která se hýbe | náklon |
| pravý sloupec | baterie |
| prázdná baterie | nabij baterii |
| křížek | jiný problém |

## Problémy

| Číslo | Problém | Co s tím |
| --- | --- | --- |
| 0 | žádný | |
| 1 | dron není připravený | nejdřív použij `připrav dron` |
| 2 | gyro neodpovídá | dotáhni 5 šroubků pod micro:bitem |
| 3 | motory neodpovídají | dotáhni šroubky a připoj baterii, nejen USB |
| 4 | barometr neodpovídá | bloky pro výšku nepůjdou, `nastav tah` ano |
| 5 | dron se při přípravě hýbal | nech ho v klidu |
| 6 | dron nestojí rovně | najdi rovnou zem |
| 7 | slabá baterie | nabij ji |
| 8 | dron se převrátil | zkontroluj vrtule a pak `připrav dron` |
| 9 | dron nemůže vzlétnout | nabij baterii a zkontroluj, že jsou vrtule na správných motorech |
| 10 | pilot byl zablokovaný | přidej do smyček čekání nebo zkontroluj šroubky |
| 11 | program se odmlčel | zasáhl blok `vypni motory po … bez příkazu` |
| 12 | jde to jen na zemi | před `vyzkoušej motor` přistaň |

## Co dron chrání

* Vypne motory, když se převrátí nebo když přestane odpovídat gyro či řadič motorů (asi po 50 ms).
* Přistane, když přestane odpovídat barometr nebo je baterie skoro prázdná. Se slabou baterií nevzlétne.
* Nikdy se nenakloní víc než o 15° a nemíří výš než 150 cm, dokud to nepovolíš.
* `vypni motory po 2 s bez příkazu` se hodí pro programy s dálkovým ovládáním.

**Jednu věc neumí:** když se zaseknou I2C vodiče mezi deskami, micro:bit čeká asi 10 sekund uvnitř
svého systému a motory se zatím točí dál. Pilot se pak nejvýš třikrát pokusí vodiče uvolnit a motory
vypnout. Rozšíření tohle čekání zkrátit nemůže. Odpoj baterii.

## Pokročilé bloky

* `nastav tah` letí se stálým výkonem místo stálé výšky. Dron se zvedne při 50 až 60 %.
* `vyzkoušej motor` roztočí jeden motor na zemi. Hodí se na kontrolu nového motoru. Sundej vrtule.
* `nastav nejvyšší výšku`, `vypni motory po … bez příkazu`, `napětí baterie`.

Informace pro vývojáře jsou v [anglickém README](https://github.com/nothrow/Airbit_V2/blob/master/README.md#development).
