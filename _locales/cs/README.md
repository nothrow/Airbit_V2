# Air:bit

[English](https://github.com/nothrow/Airbit_V2/blob/master/README.md)

Bloky pro dron **Air:bit 2** od MakeKit s micro:bitem **V2**.

V dronu sedí **pilot**. Mnohokrát za sekundu hlídá, aby byl dron rovně.
Tvůj program rovnováhu neřeší, jen pilotovi říká, co má dělat.

**Pilot nevidí výšku.** Deska ji nemá čím měřit, pokud k ní
[nepřidáš čidlo](#výška-s-čidlem). Ty určuješ *tah*: dron se zvedne asi při 50 až 60 %,
s větším tahem stoupá a s menším klesá. Někdo ho musí pořád sledovat a tah upravovat, takže k létání
potřebuješ dálkové ovládání: druhý micro:bit.

> **Novinka, která ještě neletěla.** Všechno je naladěné jen na počítačovém modelu.
> Nejdřív zkoušej bez vrtulí a potom s přivázaným dronem.

## Program pro dron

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

## Program pro dálkové ovládání

Patří do druhého micro:bitu V2, do samostatného projektu. Tohle rozšíření nepotřebuje.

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

| Ovladač | Dron |
| --- | --- |
| podrž logo | roztočí motory, nebo přistane, když už běží |
| B / A | o 2 % větší / menší tah |
| A+B | **hned vypne motory** |
| nakloň ho | nakloní se stejně |
| je vypnutý nebo daleko | po 1 sekundě vypne motory |

## První let

1. Sundej vrtule. Vyzkoušej všechny řádky tabulky.
2. Nasaď vrtule a přivaž dron krátkým provázkem k něčemu těžkému na zemi. Provázek nesmí dosáhnout
   k vrtulím. Chraň si oči.
3. Postav dron na rovnou zem, připoj baterii a 3 sekundy s ním nehýbej.
4. Podrž logo. Pomalu mačkej **B**, dokud se dron nezvedne. Potom jednou nebo dvakrát zmáčkni **A**.
5. Podržením loga přistaneš. Přistávej asi z 1 metru nebo níž, když dron zrovna nestoupá ani nepadá.

## Co je dobré vědět

* **Nejdřív `připrav dron`.** Bez něj se motory neroztočí. Po převrácení nebo výpadku spojení
  se musí použít znovu.
* **Bloky nečekají.** `otoč se` dá příkaz a program jde dál. Před dalším příkazem proto použij
  `počkej, až to dron dokončí`. Čas zabere jen tenhle blok a `připrav dron` (asi 2 sekundy),
  každý jiný je hotový do 15 ms.
* **Jinak na pořadí nezáleží.** Příkaz, který zrovna nedává smysl, třeba `otoč se` s vypnutými motory, neudělá nic.
* **Stejný tah neznamená stejnou výšku.** Jak se vybíjí baterie, stejný tah unese míň.
* **Dron neví, kde je.** I narovnaný pomalu ujíždí a časem ujíždí i otočení.
* **`přistaň` je odhad.** Pilot cítí, jaký tah dron unese, a pomalu ho ubírá. Když dron zrovna
  stoupal, ještě chvíli poletí nahoru.
* **Rozšíření nikdy nepoužívá rádio, tlačítka ani zvuk** a displej jen po bloku
  `zobrazuj stav na displeji`. Dálkové ovládání nahoře je celé ve tvém programu.

## Výška s čidlem

S barometrem **BMP280** nebo **BME280** drží pilot výšku sám a měkčeji přistává.
Všechno ostatní funguje s čidlem i bez něj stejně.

Odpoj baterii i USB a připoj modul k velkým ploškám micro:bitu v dronu:

| Modul | micro:bit |
| --- | --- |
| VCC | 3V, **nikdy ne na baterii**: čip snese jen 3,6 V |
| GND | GND |
| SDA | P2 |
| SCL | P1 |
| CSB, pokud ho má | 3V |
| SDO, pokud ho má | GND |

P0 nech být, měří se na něm baterie. Modul dej doprostřed dronu, dál od vrtulí, a volně ho přikryj
kouskem molitanu proti větru a světlu.

Vyzkoušej ho **bez vrtulí**. Tenhle program ukazuje tlak vzduchu v pascalech, obvykle mezi 90000 a 105000.
0 znamená, že čidlo neodpovídá. Když dron zvedneš o 1 metr, číslo klesne asi o 12.

```blocks
airbit.prepare()
basic.forever(function () {
    basic.showNumber(airbit.measure(AirbitMeasurement.Pressure))
})
```

Potom můžeš používat `vzlétni do výšky` a `změň výšku o`. V programu pro dron nahoře vyměň
`nastav tah na 40 %` za `vzlétni do výšky 80 cm` a `změň tah o 2 %` za `změň výšku o 10 cm`
(a -2 % za -10 cm).

* `změň výšku o 0 cm` znamená „zůstaň v této výšce“. `nastav tah` se vrátí k létání na tah.
* Počítej s tím, že výška bude kolísat o 10 až 30 cm. Tlak mění vítr od vrtulí, otevřené dveře
  i zahřívání čidla.
* Do stran dron ujíždí pořád, takže měj ovladač v ruce.
* Když čidlo přestane odpovídat, dron přistane bez něj.

## Smyčky

Smyčka bez pauzy nevadí, když je v ní nějaký blok Air:bit. Každý z nich totiž pustí pilota
ke slovu, když je na řadě. Tohle je v pořádku:

```blocks
while (airbit.isFlying()) {
    serial.writeNumber(airbit.measure(AirbitMeasurement.Thrust))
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
| 4 | barometr neodpovídá | bloky pro výšku potřebují [čidlo](#výška-s-čidlem), zkontroluj jeho dráty |
| 5 | dron se při přípravě hýbal | nech ho v klidu |
| 6 | dron nestojí rovně | najdi rovnou zem |
| 7 | slabá baterie | nabij ji |
| 8 | dron se převrátil | zkontroluj vrtule a pak `připrav dron` |
| 9 | dron nemůže vzlétnout | nabij baterii a zkontroluj, že jsou vrtule na správných motorech |
| 10 | pilot byl zablokovaný | přidej do smyček čekání nebo zkontroluj šroubky |
| 11 | program se odmlčel | příkaz dlouho nepřišel, tak dron vypnul motory nebo přistál |
| 12 | jde to jen na zemi | před `vyzkoušej motor` přistaň |

## Co dron chrání

* Vypne motory, když se převrátí nebo když přestane odpovídat gyro či řadič motorů (asi po 50 ms).
* Přistane, když je baterie skoro prázdná. Se slabou baterií motory nespustí.
* Přistane, když 10 sekund nepřijde žádný příkaz.
* Nikdy se nenakloní víc než o 15° a nepoužije větší tah než 80 %, dokud to nepovolíš. **Neví ale, kde je strop.**
* `vypni motory po 2 s bez příkazu` se hodí pro programy s dálkovým ovládáním.

**Jednu věc neumí:** když se zaseknou I2C vodiče mezi deskami, micro:bit čeká asi 10 sekund uvnitř
svého systému a motory se zatím točí dál. Pilot se pak nejvýš třikrát pokusí vodiče uvolnit a motory
vypnout. Rozšíření tohle čekání zkrátit nemůže. Odpoj baterii.

## Pokročilé bloky

* `vyzkoušej motor` roztočí jeden motor na zemi. Hodí se na kontrolu nového motoru. Sundej vrtule.
* `nastav nejvyšší tah`, `nastav nejvyšší výšku`, `vypni motory po … bez příkazu`, `napětí baterie`.

Informace pro vývojáře jsou v [anglickém README](https://github.com/nothrow/Airbit_V2/blob/master/README.md#development).
