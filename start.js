/* LXR Films -- Skript der Startseite (index.html).
   Ausgelagert, damit die Seite selbst klein bleibt und schneller erscheint:
   index.html laedt diese Datei im Kopf mit defer, sie laeuft also wie frueher
   am Ende der Seite -- nachdem alles eingelesen ist, vor DOMContentLoaded.
   Nach jeder Aenderung hier die Nummer hinter start.js?v= in index.html
   erhoehen, sonst holen Browser bis zu 10 Minuten lang die alte Fassung. */
(function () {
  /* Jedes Teil der Seite startet abgesichert: wirft eines (etwa auf einem
     ungewoehnlichen Browser), fehlt nur dieses Teil -- Projekte, Tasten und
     Karten werden trotzdem verdrahtet. */
  function sicher(name, fn) {
    try { fn(); } catch (e) {
      if (window.console && console.warn) console.warn('LXR: ' + name + ' ausgefallen', e);
    }
  }

  /* ---------- Einstellungen ----------
     Die Werte, die das Aussehen von Lichthoefen, Sternen und Korn
     bestimmen, an einer Stelle. Genau diese Namen und Zahlen zeigt das
     Reglerfeld (Adresse mit ?regler aufrufen) -- was dort eingestellt wird,
     laesst sich hier 1:1 eintragen. */
  const EINST = {
    // Lichthof: Staerke und Groesse
    hofDeck: 0.8,        // Deckkraft des Hofs (Grundwert)
    hofDeckAb: 0.26,     // so viel weniger Deckkraft bei sehr hellen Hoefen
    hofUeber: 90,        // Ueberstand je Seite, % der Bildgroesse
    // Lichthof: Farbe (aus dem Bild genommen, dann so bearbeitet)
    hofSaett: 1.2,       // Nachsaettigung, Faktor
    hofDeckel: 0.62,     // Obergrenze der Buntheit (gegen Neon), 0..1
    hofAnheb: 1.2,       // Helligkeit: Anhebung, Faktor
    hofMin: 118,         // Helligkeit: Untergrenze, 0..255
    hofMax: 178,         // Helligkeit: Obergrenze, 0..255
    // Lichthof: Verlauf -- Deckkraft bei 8, 18, 30, 42, 56, 72, 86 % des Radius
    hofS1: 0.85, hofS2: 0.60, hofS3: 0.36, hofS4: 0.19, hofS5: 0.085, hofS6: 0.028, hofS7: 0.006,
    // Lampenschein (zweite Lage ueber einer Lichtquelle im Bild)
    lampeDeck: 0.34,     // Deckkraft
    lampeHell: 168,      // Helligkeit, 0..255
    // Textschein der Textsektionen
    textA: 0.065, textB: 0.045,    // Deckkraft oben links / unten rechts
    textRA: 420, textRB: 380,      // groesster Radius in px
    // Sterne
    sternA: 155, sternB: 90,       // Anzahl je Kachel (600 px / 437 px), PC
    sternAH: 410, sternBH: 240,    // dasselbe auf dem Handy (bis 700 px Breite)
    sternR0: 0.5,        // Radius des schwaechsten Sterns, px
    sternRZ: 1.7,        // + so viel fuer den staerksten, px
    sternPot: 3.2,       // Verteilung: je hoeher, desto mehr schwache Sterne
    sternW0: 13,         // Helligkeit des schwaechsten Sterns, 0..255
    sternWZ: 75,         // + so viel fuer den staerksten
    sternReich: 1.7,     // Schein-Reichweite, mal Radius
    sternKern: 0.55,     // voll heller Kern, Anteil der Reichweite
    // Korn
    kornMitte: 0.105,    // Deckkraft der Mittelton-Lage (overlay)
    kornTiefe: 0.07      // Deckkraft der Tiefen-Lage (wirkt wie screen)
  };
  const STANDARD = Object.assign({}, EINST);
  const REGLER = /[?&]regler\b/.test(location.search);
  if (REGLER) {
    try { Object.assign(EINST, JSON.parse(localStorage.getItem('lxr-regler') || '{}')); } catch (e) {}
  }
  const reglerHaken = {};

  /* ---------- Korn-Kacheln ----------
     Die Kacheln lagen bisher als verlustbehaftetes WebP in der Datei. Genau bei
     Rauschen erzeugt diese Kompression sichtbare 4x4-Bloecke -- daher der
     klumpige, videoartige Eindruck. Hier werden sie stattdessen beim Laden
     gerechnet: verlustfrei, ein Korn genau ein Bildpunkt gross, und ohne dass
     dafuer Daten uebertragen werden muessen.

     Zwei Kacheln, weil ein Mischmodus allein nicht ueber den ganzen
     Tonwertumfang traegt:
       "mitte"  -- Normalverteilung um 128 (der neutrale Wert fuer "overlay").
                   Moduliert Mitteltoene, also Fotos und den Film.
       "tiefen" -- vereinzelte weisse Koerner auf durchsichtigem Grund (wirkt wie "screen").
                   Schwarz laesst den Untergrund unveraendert, nur die Koerner
                   treten hervor -- so bekommen auch die dunklen Flaechen Korn,
                   ohne dass die Schwaerzen aufgehellt werden. */
  sicher('Korn', function buildGrain() {
    /* Die Kachel wird doppelt so fein gerechnet wie sie spaeter angezeigt wird
       und erst am Ende einmal sauber heruntergerechnet. Das ist der Grund,
       warum das Korn rund statt kantig wirkt: bei einem Korn, das direkt in
       Bildschirmpunkten entsteht, IST jedes Korn ein Quadrat. Erst durch das
       Herunterrechnen bekommen die Koerner weiche, runde Raender.

       Zweiter Punkt: die Werte werden ueber eine weiche Kennlinie abgebildet
       (Tangens hyperbolicus) statt am Ende hart abgeschnitten. Abgeschnittene
       Werte ergeben Koerner mit flachem Deckel und harter Kante -- genau der
       grobe Eindruck, der weg sollte. */
    const DPR = window.devicePixelRatio || 1;
    const ZIEL = Math.round(256 * Math.min(2, DPR));   // Kachel in Bildpunkten
    const S = ZIEL * 2;                                // doppelt so fein gerechnet

    /* Normalverteilte Werte einmal vorrechnen und danach nur noch auslosen.
       Die Verteilung Punkt fuer Punkt zu berechnen waere bei ueber einer
       Million Bildpunkten spuerbare Rechenzeit beim Seitenaufbau. */
    const GLOCKE = new Float32Array(8192);
    for (let i = 0; i < GLOCKE.length; i++) {
      let s = 0;
      for (let k = 0; k < 6; k++) s += Math.random();
      GLOCKE[i] = (s - 3) / 0.7071;      // Mittelwert 0, Standardabweichung 1
    }

    /* Leistung, ohne am Ergebnis etwas zu aendern. Gemessen auf einem Handy
       mit vierfach gedrosseltem Prozessor lag hier eine einzige Aufgabe von
       rund 370 ms, die den Seitenaufbau blockiert hat. Vier Aenderungen:
       1. Weichzeichnung in einem Durchgang je Richtung mit dem Kern
          1-4-6-4-1 statt zweimal 1-2-1. Das ist rechnerisch dasselbe (der
          eine Kern IST die zweimalige Anwendung des anderen), nur halb so
          viele Durchlaeufe.
       2. Die Kennlinie (Tangens hyperbolicus) wird einmal als Tabelle
          vorgerechnet statt fuer jeden der rund zwei Millionen Bildpunkte neu.
          Die Tabelle ist so fein, dass hoechstens vereinzelte Punkte um eine
          von 256 Stufen abweichen.
       3. Ein schneller Zufallsgenerator (mulberry32) statt Math.random fuer
          die Million Auslosungen je Kachel -- gleiche Gleichverteilung.
       4. Das PNG wird mit toBlob im Hintergrund kodiert statt mit toDataURL
          auf dem Hauptfaden, und jeder Arbeitsschritt laeuft als eigene
          Aufgabe erst nach dem ersten Bild. Die Seite steht damit, bevor
          gerechnet wird; das Korn liegt ohnehin unter dem Hero-Film. */
    let saat = 0;                 // wird erst beim ersten Rauschfeld gesetzt
    function zufall() {
      saat = (saat + 0x6D2B79F5) | 0;
      let z = Math.imul(saat ^ (saat >>> 15), 1 | saat);
      z = (z + Math.imul(z ^ (z >>> 7), 61 | z)) ^ z;
      return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
    }

    function gewuerfelt(n) {
      const f = new Float32Array(n);
      for (let i = 0; i < n; i++) f[i] = GLOCKE[(zufall() * 8192) | 0];
      return f;
    }

    /* 1-4-6-4-1 je Richtung, umlaufend, damit die Kachel nahtlos bleibt.
       Ergibt runde Koerner statt Einzelpunkte. Die beiden Richtungen sind
       getrennte Funktionen, damit sie als getrennte Aufgaben laufen koennen. */
    function weichQuer(src, K) {
      const tmp = new Float32Array(K * K);
      for (let y = 0; y < K; y++) {
        const z = y * K;
        for (let x = 0; x < K; x++) {
          const l2 = x > 1 ? x - 2 : x + K - 2, l1 = x ? x - 1 : K - 1;
          const r1 = x + 1 < K ? x + 1 : x + 1 - K, r2 = x + 2 < K ? x + 2 : x + 2 - K;
          tmp[z + x] = (src[z + l2] + src[z + r2]
                      + 4 * (src[z + l1] + src[z + r1]) + 6 * src[z + x]) * 0.0625;
        }
      }
      return tmp;
    }
    function weichHoch(tmp, K) {
      const out = new Float32Array(K * K);
      for (let y = 0; y < K; y++) {
        const o2 = (y > 1 ? y - 2 : y + K - 2) * K, o1 = (y ? y - 1 : K - 1) * K;
        const u1 = (y + 1 < K ? y + 1 : y + 1 - K) * K, u2 = (y + 2 < K ? y + 2 : y + 2 - K) * K;
        const z = y * K;
        for (let x = 0; x < K; x++) {
          out[z + x] = (tmp[o2 + x] + tmp[u2 + x]
                      + 4 * (tmp[o1 + x] + tmp[u1 + x]) + 6 * tmp[z + x]) * 0.0625;
        }
      }
      return out;
    }

    // Auf die tatsaechliche Streuung normieren statt auf einen geschaetzten
    // Faktor.
    function norm(f) {
      let s2 = 0;
      for (let i = 0; i < f.length; i++) s2 += f[i] * f[i];
      const sd = Math.sqrt(s2 / f.length) || 1;
      for (let i = 0; i < f.length; i++) f[i] /= sd;
      return f;
    }

    // Eine feine Lage. Gemessen: Korngroesse 0,96 px.
    function wuerfeln() {
      if (!saat) saat = ((Math.random() * 4294967296) >>> 0) || 1;
      return gewuerfelt(S * S);
    }

    function alsUrl(canvas, fertig) {
      if (canvas.toBlob) {
        canvas.toBlob(function (b) {
          fertig('url("' + (b ? URL.createObjectURL(b) : canvas.toDataURL('image/png')) + '")');
        }, 'image/png');
      } else {
        fertig('url("' + canvas.toDataURL('image/png') + '")');
      }
    }

    // Tabelle fuer die Kennlinie: 1/1024 Schritt ueber -8 .. +8.
    const TAB_N = 16384, TAB_S = 1024, TAB_M = 8;
    const kleinEndig = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

    /* weiss: statt grauer Deckung weisse Koerner, deren Grauwert in der
       Deckkraft steckt. "screen" mit Grauwert a und Ebenen-Deckkraft o ergibt
       G + o*a*(1-G) -- genau dasselbe wie Weiss mit Deckkraft o*a normal
       darueber gelegt. Das Bild bleibt bis aufs Bit gleich, aber normales
       Ueberblenden braucht keinen eigenen Mischschritt ueber den ganzen
       Schirm, bei dem die Grafikkarte erst den Grund darunter auslesen muss.
       Verkleinert wird in vormultiplizierter Deckung -- der Mittelwert der
       Deckkraft ist derselbe wie vorher der Mittelwert der Grauwerte. */
    function tile(feld, abbild, fertig, weiss) {
      const tab = new Uint32Array(TAB_N);
      for (let i = 0; i < TAB_N; i++) {
        const v = abbild((i + 0.5) / TAB_S - TAB_M);
        const g = v < 0 ? 0 : (v > 255 ? 255 : v) | 0;
        tab[i] = weiss
          ? (kleinEndig ? ((g << 24) | 0xFFFFFF) >>> 0 : (0xFFFFFF00 | g) >>> 0)
          : (kleinEndig ? (0xFF000000 | (g << 16) | (g << 8) | g) >>> 0
                        : ((g << 24) | (g << 16) | (g << 8) | 0xFF) >>> 0);
      }
      const gross = document.createElement('canvas');
      gross.width = gross.height = S;
      /* Die Leinwaende fuer Korn und Sterne liegen im Hauptspeicher
         (willReadFrequently): am Ende wird ohnehin ein PNG daraus, und das
         Zuruecklesen von der Grafikkarte hielt den Hauptthread beim Laden
         spuerbar an. Die Kacheln weichen dadurch hoechstens um eine
         Tonwertstufe ab -- bei 7-10 % Deckkraft auf dem Schirm unsichtbar. */
      const gctx = gross.getContext('2d', { willReadFrequently: true });
      const im = gctx.createImageData(S, S);
      const px = new Uint32Array(im.data.buffer);
      for (let p = 0; p < px.length; p++) {
        let i = ((feld[p] + TAB_M) * TAB_S) | 0;
        if (i < 0) i = 0; else if (i >= TAB_N) i = TAB_N - 1;
        px[p] = tab[i];
      }
      gctx.putImageData(im, 0, 0);

      // Einmal sauber halbieren -- das gibt den Koernern ihre runde Form.
      const klein = document.createElement('canvas');
      klein.width = klein.height = ZIEL;
      const kctx = klein.getContext('2d', { willReadFrequently: true });
      kctx.imageSmoothingEnabled = true;
      kctx.imageSmoothingQuality = 'high';
      kctx.drawImage(gross, 0, 0, ZIEL, ZIEL);
      alsUrl(klein, fertig);
    }

    /* Sternenkachel, deckend. Schwarzer Grund, graue Sterne -- siehe den
       Mischmodus im CSS: der Grauwert eines Sterns ist zugleich die
       Helligkeitsschwelle, ab der er verschwindet.
       Jeder Stern wird neunmal gezeichnet, einmal an seinem Platz und
       achtmal um je eine Kachelbreite versetzt. Nur so laeuft er am Rand
       sauber in die Nachbarkachel weiter, statt dort abgeschnitten zu werden.
       Die Staerke ist stark rechtsschief verteilt (Potenz 2,6): sehr viele
       schwache, wenige helle. Ein gleichverteilter Himmel sieht aus wie
       hingestreut, ein schiefer wie gewachsen -- und nur die wenigen hellen
       ueberstehen einen Lichthof. */
    function sternenkachel(kante, zahl, fertig) {
      /* Bislang deckte sich die Aufloesung der Kachel mit ihrer Groesse in
         CSS-Pixeln (background-size steht in .sterne fest auf
         600px/437px). Auf jedem Bildschirm mit mehr als einem Geraetepixel
         je CSS-Pixel -- praktisch jedes moderne Handy -- hat der Browser das
         Bild beim Anzeigen deshalb hochskaliert und dabei weichgezeichnet:
         genau das war der Grund fuer "unscharfe" Sterne. Jetzt wird, wie
         beim Korn, in Geraetepixeln gezeichnet (gedeckelt bei 2x -- mehr
         braeuchte kein Auge), bei gleicher CSS-Groesse. */
      const SKAL = Math.min(2, DPR);
      const K = Math.round(kante * SKAL);
      const c = document.createElement('canvas');
      c.width = c.height = K;
      const x = c.getContext('2d', { willReadFrequently: true });   // siehe tile()
      x.fillStyle = '#000';
      x.fillRect(0, 0, K, K);
      x.globalCompositeOperation = 'lighter';   // Sterne addieren, nicht decken
      for (let i = 0; i < zahl; i++) {
        const px = Math.random() * K;
        const py = Math.random() * K;
        /* Die Staerke entscheidet ueber die Dichte, nicht ueber den Glanz.
           Weil die Ebene mit "lighten" rechnet, ist der Grauwert eines Sterns
           zugleich die Grundhelligkeit, ab der er verschwindet. Die Obergrenze
           ist deshalb kein Geschmackswert, sondern eine Messung: der freie
           Himmel erreicht an seinen hellsten Stellen -- dicht an den
           Lichthoefen -- rund 90 von 255. Eine Obergrenze von 88 heisst also,
           dass dort kein einziger Stern mehr durchkommt.
           Vorher stand hier 221. Damit blieben ueber dem hellsten Grund noch
           rund 40 % aller Sterne stehen, und der Himmel war praktisch
           gleichmaessig besetzt.
           Die Potenz 3,2 (vorher 2,6) staffelt die Staerken staerker nach
           unten. Gerechnet ueber die gemessenen Grundhelligkeiten bleiben
           uebrig: 100 % im Dunkeln, rund 55 % bei mittlerem Grund, 9 % bei 68,
           3 % bei 85 und null ab 88. Das ist der Verlauf von voll ueber
           vereinzelt nach leer. */
        const st = Math.pow(Math.random(), EINST.sternPot);
        const r = (EINST.sternR0 + st * EINST.sternRZ) * (kante / 600) * SKAL;
        const w = Math.min(255, Math.round(EINST.sternW0 + st * EINST.sternWZ));
        /* Kuerzere Reichweite (3,2 -> 1,7 mal der Kernradius) und ein Kern,
           der bis zur Haelfte des Radius voll hell bleibt statt gleich ab
           dem Mittelpunkt zu verblassen -- ein harter, klar umrissener
           Punkt statt einer weichen Wolke. */
        const REICHWEITE = EINST.sternReich;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const ax = px + dx * K, ay = py + dy * K;
            const rand = 8 * SKAL;
            if (ax < -rand || ay < -rand || ax > K + rand || ay > K + rand) continue;
            const g = x.createRadialGradient(ax, ay, 0, ax, ay, r * REICHWEITE);
            g.addColorStop(0, 'rgb(' + w + ',' + w + ',' + w + ')');
            g.addColorStop(EINST.sternKern, 'rgb(' + w + ',' + w + ',' + w + ')');
            g.addColorStop(1, 'rgb(0,0,0)');
            x.fillStyle = g;
            x.beginPath();
            x.arc(ax, ay, r * REICHWEITE, 0, 6.2832);
            x.fill();
          }
        }
      }
      alsUrl(c, fertig);
    }

    const root = document.documentElement;
    // Kachel genau im Raster der Bildpunkte anzeigen -- kein Umrechnen.
    root.style.setProperty('--grain-size', (ZIEL / DPR) + 'px');

    /* Mitteltoene: um den neutralen Wert 128, leicht unsymmetrisch. Ein
       Silberkorn setzt Dichte, es nimmt keine weg -- die Verteilung einer
       Filmschicht ist zur hellen Seite hin etwas laenger gezogen. Ein exakt
       symmetrisches Rauschen ist das Erkennungszeichen eines Sensors. */
    function mitteAbbild(n) { return 128 + 62 * Math.tanh(n * (n > 0 ? 0.70 : 0.55)); }
    /* Tiefen: der Betrag der Abweichung, damit JEDER Bildpunkt Korn traegt.
       Diese Kachel liegt auch in der stillstehenden Dither-Schicht. */
    function tiefenAbbild(n) { return 77 * Math.tanh((n < 0 ? -n : n) * 0.72); }

    function setze(name) {
      return function (url) { root.style.setProperty(name, url); };
    }
    /* Die Sterne werden sofort gezeichnet -- das kostet nur wenige
       Millisekunden; teuer war allein das Kodieren, und das laeuft jetzt im
       Hintergrund. */
    try {
      /* Mehr Sterne, auf dem Handy deutlich mehr. Die Kacheln sind in
         CSS-Pixeln bemessen, die Dichte je Flaeche ist also auf jedem Geraet
         gleich -- aber auf dem kleinen Schirm stehen die Bilder ueber die
         ganze Breite, ihre Hoefe decken dort anteilig mehr Himmel ab, und
         was frei bleibt, ist schmal. PC: 96/56 -> 124/72 (+30 %),
         Handy: 330/192 -- gezaehlt rund 1,7-mal so viele sichtbare Sterne
         je Flaeche wie am PC. */
      const handy = window.matchMedia('(max-width: 700px)').matches;
      /* Noch etwas mehr: PC 124/72 -> 155/90, Handy 330/192 -> 410/240
         (Verhaeltnis Handy zu PC bleibt bei rund 2,65). */
      reglerHaken.sterne = function () {
        sternenkachel(600, Math.round(handy ? EINST.sternAH : EINST.sternA), setze('--sterne-a'));
        sternenkachel(437, Math.round(handy ? EINST.sternBH : EINST.sternB), setze('--sterne-b'));
      };
      reglerHaken.sterne();
    } catch (e) { /* ohne Sterne ist der Himmel leer, aber nichts kaputt */ }

    // Das Korn: jeder Schritt eine eigene Aufgabe, dazwischen darf der
    // Browser zeichnen.
    let feld = null;
    /* Je Kachel vier Schritte, jeder auch auf einem gedrosselten Handy
       unter 50 ms -- ab dieser Dauer gilt eine Aufgabe als blockierend. */
    function kachel(abbild, name, weiss) {
      return [
        function () { feld = wuerfeln(); },
        function () { feld = weichQuer(feld, S); },
        function () { feld = norm(weichHoch(feld, S)); },
        function () { tile(feld, abbild, setze(name), weiss); feld = null; }
      ];
    }
    const schritte = kachel(mitteAbbild, '--grain-mid-img')
      .concat(kachel(tiefenAbbild, '--grain-dark-img', true));
    function weiter() {
      const s = schritte.shift();
      if (!s) return;
      try { s(); } catch (e) { /* ohne Korn oder Sterne: ruhiger, nichts kaputt */ }
      setTimeout(weiter, 0);
    }
    requestAnimationFrame(function () { setTimeout(weiter, 0); });
  });

  /* ---------- Teelicht ----------
     Ein warmes, unruhiges Licht ueber der Seite. Frueher lagen hier zwei
     Effekte: senkrechte Laufstreifen und ein Helligkeitszucken. Die Streifen
     sind entfallen -- geblieben ist das Flackern, und das laeuft jetzt so dicht
     und so unregelmaessig, dass es wie eine Kerzenflamme wirkt statt wie eine
     gelegentliche Stoerung. */
  sicher('Teelicht', function teelicht() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const zucken = document.getElementById('zucken');
    if (!zucken) return;

    function einmal(el, vorbereiten) {
      if (el.classList.contains('laeuft')) return;
      vorbereiten(el);
      el.classList.add('laeuft');
      el.addEventListener('animationend', function ende() {
        el.classList.remove('laeuft');
        el.removeEventListener('animationend', ende);
      });
    }

    /* Gleichverteilte Abstaende klingen wie ein Metronom: nie kuerzer als das
       Minimum, nie laenger als das Maximum, im Mittel immer dasselbe. Eine
       Flamme haelt keinen Takt -- mal zuckt sie zweimal kurz hintereinander,
       mal steht sie einen Moment ruhig. Das leistet eine Exponentialverteilung
       (Poisson): der naechste Zeitpunkt haengt nicht davon ab, wie lange der
       letzte her ist. */
    function abstand(mittel, minimum) {
      return minimum + (-Math.log(1 - Math.random()) * mittel);
    }

    function planen(fn, mittel, minimum) {
      setTimeout(function () {
        // Im Hintergrundtab passiert nichts -- das spart Rechenzeit und
        // verhindert, dass sich beim Zurueckkommen etwas staut. Ebenso nicht
        // unter einer offenen Projektseite, die das Licht ohnehin verdeckt.
        if (!document.hidden && !document.body.classList.contains('bg-ruht')) fn();
        planen(fn, mittel, minimum);
      }, abstand(mittel, minimum));
    }

    planen(function () {
      einmal(zucken, function (e) {
        // Ein weiches Atmen der Belichtung, kein Blitz.
        e.style.setProperty('--dauer', (0.7 + Math.random() * 1.3).toFixed(2) + 's');
        // Mal kaum zu sehen, mal deutlicher -- das nimmt dem Licht die Regelmaessigkeit.
        e.style.setProperty('--staerke', (0.3 + Math.random() * 0.7).toFixed(2));
      });
    }, 2100, 450);    // im Mittel alle 2,6 s, stark schwankend
  });

  const page = document.getElementById('page');
  const body = document.body;
  const SEITENTITEL = document.title;

  const SHUT_MS  = 900;  // Blende faehrt zu
  const FRAME_MS = 800;  // Blende oeffnet auf den bleibenden Kinorahmen
  const EXIT_MS  = 700;  // Blende faehrt beim Schliessen wieder zu

  let current = null;
  let busy = false, spaeter = null, oeffnet = false, zuNachOeffnen = false;
  let oeffner = null;   // was den Fokus hatte, als die Projektansicht aufging
  let ruheZeit = null, heroPausiert = false;

  /* ---------- Video ----------
     YouTube, aber ohne sichtbare YouTube-Oberfläche: nocookie-Domain, alle
     Bedienelemente des Players abgeschaltet, eigene Steuerung darüber, und das
     iframe nimmt keine Klicks an -- niemand landet versehentlich auf YouTube.
     Gesteuert wird ueber YouTubes offizielle IFrame-API (iframe_api): sie ist
     dokumentiert und wird von YouTube stabil gehalten -- das rohe
     Nachrichtenformat darunter nicht. Das Skript wird erst beim ersten
     Oeffnen eines Projekts geladen. Befehle vor der Bereitschaft des Players
     werden gesammelt und danach ausgefuehrt.
     Trägt eine Stage keine Video-ID, bleibt einfach das Standbild stehen. */
  let ytLaden = null;
  function ytApi() {
    if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
    if (ytLaden) return ytLaden;
    ytLaden = new Promise(function (fertig, fehler) {
      const vorher = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = function () {
        if (typeof vorher === 'function') vorher();
        fertig(window.YT);
      };
      const sk = document.createElement('script');
      sk.src = 'https://www.youtube.com/iframe_api';
      sk.async = true;
      sk.onerror = function () { ytLaden = null; sk.remove(); fehler(new Error('YouTube-API')); };
      document.head.appendChild(sk);
    });
    return ytLaden;
  }

  function ytCommand(iframe, func, args) {
    if (!iframe) return;
    const p = iframe._yt;
    if (p && p.bereit) {
      if (typeof p.player[func] === 'function') {
        try { p.player[func].apply(p.player, args || []); } catch (e) {}
      }
    } else {
      (iframe._warte = iframe._warte || []).push([func, args]);
    }
  }

  function ytParams(id, extra) {
    const p = [
      'autoplay=1', 'mute=1', 'controls=0', 'rel=0', 'modestbranding=1',
      'playsinline=1', 'iv_load_policy=3', 'fs=0', 'disablekb=1',
      'showinfo=0', 'cc_load_policy=0', 'color=white', 'enablejsapi=1'
    ].concat(extra || []);
    // origin nur bei echter Web-Adresse -- als lokale Datei waere es "null"
    // und YouTube verweigert die Einbettung.
    if (location.protocol === 'http:' || location.protocol === 'https:') {
      p.push('origin=' + encodeURIComponent(location.origin));
    }
    return p.join('&');
  }

  /* Deckt eine beliebig geformte Fläche mit einem stets exakt 16:9 grossen
     Player ab. Ohne diese Rechnung weicht das iframe vom 16:9-Raster ab und
     YouTube legt selbst schwarze Balken hinein. */
  /* Ueberzoom, jetzt nur noch 2 % statt 18 %.
     Begruendet war der grosse Wert damit, dass YouTube Kanalname und
     Bedienflaechen in die Randzonen des Players einblendet. Nachgemessen tut
     es das hier nicht: ueber 40 Sekunden Laufzeit ist mit 1,0 keine einzige
     YouTube-Flaeche im Bild erschienen. Die Oberflaeche braucht einen Zeiger
     ueber dem Player, und das iframe nimmt gar keine Zeigerereignisse an.
     Die 18 % waren dagegen teuer: das iframe war in jeder Richtung 18 %
     groesser als die sichtbare Flaeche, es wurde also rund ein Drittel aller
     Bildpunkte weggeschnitten. Der Player lieferte 720 Zeilen, davon blieben
     sichtbar knapp 610 auf 630 Bildpunkten Hoehe -- das Bild wurde also sogar
     wieder hochgerechnet. Genau das sah weich aus.
     Bei 1,02 bleibt nur eine Reserve gegen Rundungskanten am Rand.
     Nebenwirkung, bewusst in Kauf genommen: der Film hat in einigen
     Einstellungen eigene schwarze Balken (Breitwand im 16:9-Kasten). Die
     wurden vom Ueberzoom bisher mit weggeschnitten und sind jetzt zu sehen --
     dafuer steht der Bildausschnitt so, wie er im Schnitt angelegt wurde. */
  const UEBERZOOM = 1.02;

  /* Die groesste Flaeche im Format des Films, die in den Vollbildkasten
     passt. Bewusst ohne jede Bildschirmeinheit: gerechnet wird aus dem
     Elternkasten, wie er in diesem Augenblick tatsaechlich ist.
     Beschnitten wird nicht. Ein 16:9-Film auf einem Telefon im Querformat
     (rund 2,2:1) laesst sich nur entweder seitlich einrahmen oder oben und
     unten anschneiden -- und einen Film anzuschneiden heisst, den Bildrand
     wegzunehmen, den jemand beim Schnitt gesetzt hat. */
  function passeBuehne(wrap, stage, drin) {
    if (!drin) { stage.style.width = ''; stage.style.height = ''; return; }
    const W = wrap.clientWidth, H = wrap.clientHeight;
    if (!W || !H) return;
    const ar = parseFloat(getComputedStyle(stage).getPropertyValue('--ar')) || (16 / 9);
    let w = W, h = W / ar;
    if (h > H) { h = H; w = H * ar; }
    stage.style.width = Math.round(w) + 'px';
    stage.style.height = Math.round(h) + 'px';
  }
  function fitFrame(box, frame, overscan) {
    const w = box.clientWidth;
    const h = box.clientHeight;
    if (!w || !h) return;
    const VIDEO_AR = 16 / 9;
    let fw = w;
    let fh = w / VIDEO_AR;
    if (fh < h) { fh = h; fw = h * VIDEO_AR; }
    const z = overscan || 1.04;
    frame.style.width = Math.ceil(fw * z) + 'px';
    frame.style.height = Math.ceil(fh * z) + 'px';
  }

  const fitted = [];
  function registerFit(box, frame, overscan) {
    fitted.push([box, frame, overscan]);
    fitFrame(box, frame, overscan);
  }
  window.addEventListener('resize', function () {
    fitted.forEach(function (p) { fitFrame(p[0], p[1], p[2]); });
  });

  /* Meldet zurück, wann der Film tatsächlich läuft: Zustand aus den
     Ereignissen der IFrame-API, Laufzeit per getCurrentTime(). */
  /* YouTube blendet in den ersten Sekunden jedes eingebetteten Films Titel,
     Kanalnamen, ein Pausensymbol und sein Logo ein. Das laesst sich durch
     KEINEN Einbettungsparameter abschalten -- controls=0 und modestbranding=1
     verhindern es nachweislich nicht, und ein Zuruckspulen loest es erneut aus.
     Einzige verlaessliche Loesung: den Player verdeckt halten (das Standbild
     bleibt davor stehen), bis die Anzeige von selbst verschwunden ist.
     Als Beleg dient die tatsaechlich abgespielte Laufzeit. */
  /* Damit dabei nicht die ersten Sekunden des Films verloren gehen, laeuft er
     hinter dem Standbild in Viertel-Geschwindigkeit an. Nachgemessen
     (Oktober 2026): die Einblendung richtet sich nach der Uhr, nicht nach der
     Filmzeit -- sie ist nach rund 4,5 s weg, egal wie langsam der Film laeuft,
     und ein Tempowechsel loest sie (anders als Spulen) nicht erneut aus. Der
     Film steht dann erst bei gut einer Sekunde; mit normalem Tempo wird er
     aufgedeckt. Vorher fehlten die ersten 5,5 s. */
  const ANLAUF_TEMPO = 0.25;
  const EINBLENDUNG_MS = 4900;
  /* Kommt bis dahin kein laufender Film zustande (YouTube blockiert, offline,
     Film nicht verfuegbar), bleibt das Standbild stehen und ein Hinweis mit
     Link zu YouTube erscheint -- statt blind ein schwarzes Fehlerbild zu zeigen. */
  const PLAY_FALLBACK_MS = 14000;

  /* Dasselbe gilt fuer jedes Fortsetzen nach einer Pause und fuer laengeres
     Nachladen: YouTube zeigt dann wieder rund drei Sekunden seine Oberflaeche,
     oben angeschnitten und in der Mitte ein Pausensymbol. Der Player wird
     deshalb verdeckt, stumm ein Stueck vor die Haltestelle gespult und erst an
     genau dieser Stelle wieder gezeigt -- man sieht den Film dort
     weiterlaufen, wo er stand, nur ohne YouTubes Einblendung. */
  const WEITER_VORLAUF = 4;
  const PUFFER_MS = 700;
  const ABDECK_MS = 850;    // bis das Standbild ganz deckt (CSS: Bild 0.8 s, Player 0.7 s)

  function watchPlayer(frame, opts) {
    let baseTime = null;
    let shown = false;
    let zeit = null;          // zuletzt gemeldete Laufzeit
    let ziel = null;          // ab hier nach dem Fortsetzen wieder zeigen
    let zurueck = false;      // der Ruecksprung ist beim Player angekommen
    let puffer = null;
    let spaeter = null;

    let startUhr = null;      // seit wann der Film verdeckt wirklich laeuft
    function arm() {
      baseTime = null; ziel = null; shown = false; startUhr = null;
      ytCommand(frame, 'setPlaybackRate', [ANLAUF_TEMPO]);
    }

    function ohneUntertitel() {
      // Automatische Untertitel saessen unten im abgeschnittenen Bereich.
      // Das Entladen allein liess die gewaehlte Spur stehen (Gaertnerei: "de"),
      // und YouTube zeichnete sie wieder -- deshalb auch die Spur leeren.
      ytCommand(frame, 'setOption', ['captions', 'track', {}]);
      ytCommand(frame, 'unloadModule', ['captions']);
      ytCommand(frame, 'unloadModule', ['cc']);
    }

    function show() {
      if (shown) return;
      shown = true;
      // Der Notnagel gilt nur fuer den ersten Anlauf -- sonst deckte er bei
      // einer Pause um die 14. Sekunde den zurueckgespulten Film samt
      // YouTube-Einblendung auf.
      clearTimeout(fallback);
      ytCommand(frame, 'setPlaybackRate', [1]);   // Anlauf war verlangsamt
      ohneUntertitel();
      opts.onShow();
    }

    function hide() {
      if (!shown) return;
      shown = false;
      if (opts.onHide) opts.onHide();
    }

    function weiter() {
      clearTimeout(puffer); puffer = null;
      clearTimeout(spaeter); spaeter = null;
      const stand = zeit;
      const warZuSehen = shown;
      if (shown) { shown = false; if (opts.onCover) opts.onCover(); }
      ytCommand(frame, 'mute');
      if (stand === null || stand < WEITER_VORLAUF + 1) arm();
      else { ziel = stand; zurueck = false; }
      function los() {
        spaeter = null;
        ytCommand(frame, 'seekTo', [ziel === null ? 0 : ziel - WEITER_VORLAUF, true]);
        ytCommand(frame, 'playVideo');
      }
      // Erst spulen, wenn das Standbild ganz davor steht -- sonst blitzte
      // waehrend der Blende die zurueckgespulte Stelle auf.
      if (warZuSehen) spaeter = setTimeout(los, ABDECK_MS); else los();
    }

    function halt() {
      clearTimeout(spaeter); spaeter = null;
      ytCommand(frame, 'pauseVideo');
    }

    let lief = false;          // der Film hat schon einmal gespielt

    function zustand(st) {
      // Bei jedem Anlaufen erneut: YouTube laedt die Untertitel sonst nach.
      if (st === 1) { lief = true; ohneUntertitel(); }
      // Film zu Ende: Player sofort wieder verdecken, sonst erscheinen
      // YouTubes Abspann-Vorschlaege.
      if (st === 0) {
        hide();
        if (opts.loop) {
          arm();
          ytCommand(frame, 'seekTo', [0, true]);
          ytCommand(frame, 'playVideo');
        }
        return;
      }
      // Laengeres Nachladen, waehrend der Film zu sehen ist.
      if (st === 3 && shown && !puffer) {
        puffer = setTimeout(weiter, PUFFER_MS);
      } else if (st !== 3) {
        clearTimeout(puffer); puffer = null;
      }
    }

    function laufzeit(t) {
      if (ziel !== null) {
        if (t < ziel - 1) zurueck = true;
        else if (zurueck && t >= ziel) { ziel = null; show(); }
        return;
      }
      zeit = t;
      if (shown) return;
      // Ein Ruecksprung (Neustart) setzt den Beleg neu an -- direkt nach
      // dem Spulbefehl meldet der Player noch kurz die alte Zeit.
      if (baseTime === null || t < baseTime) { baseTime = t; startUhr = null; return; }
      if (t > baseTime && startUhr === null) startUhr = performance.now();
      if (startUhr !== null && performance.now() - startUhr >= EINBLENDUNG_MS) {
        show();
      }
    }

    let fehlerGemeldet = false;
    function fehler() {
      if (fehlerGemeldet || shown) return;
      fehlerGemeldet = true;
      if (opts.onFehler) opts.onFehler();
    }

    let takt = null;
    let aus = false;
    ytApi().then(function (YT) {
      if (aus) return;
      const p = { bereit: false, player: null };
      frame._yt = p;
      p.player = new YT.Player(frame, {
        events: {
          onReady: function () {
            if (aus) return;
            p.bereit = true;
            ohneUntertitel();
            if (!shown && ziel === null) ytCommand(frame, 'setPlaybackRate', [ANLAUF_TEMPO]);
            const warte = frame._warte || [];
            frame._warte = null;
            warte.forEach(function (c) { ytCommand(frame, c[0], c[1]); });
            takt = setInterval(function () {
              try {
                const t = p.player.getCurrentTime();
                if (typeof t === 'number') laufzeit(t);
              } catch (e) {}
            }, 250);
          },
          onStateChange: function (e) { if (!aus) zustand(e.data); },
          onError: function () { if (!aus) fehler(); }
        }
      });
    }, fehler);

    // Notnagel: Hat der Film schon gespielt, nur der Beleg fehlt, wird er
    // gezeigt. Lief er nie, bleibt das Standbild mit dem Hinweis.
    const fallback = setTimeout(function () { if (lief) show(); else fehler(); }, PLAY_FALLBACK_MS);

    return {
      replay: function () {
        arm();
        ytCommand(frame, 'seekTo', [0, true]);
        ytCommand(frame, 'playVideo');
      },
      weiter: weiter,
      halt: halt,
      deckt: function () { return ziel !== null; },
      stop: function () {
        aus = true;
        clearInterval(takt);
        clearTimeout(fallback);
        clearTimeout(puffer);
        clearTimeout(spaeter);
        if (frame._yt && frame._yt.player && frame._yt.player.destroy) {
          try { frame._yt.player.destroy(); } catch (e) {}
        }
        frame._yt = null;
      }
    };
  }

  /* ---------- Vollbild ----------
     Blende zu, umbauen, Blende auf -- dieselbe Abfolge wie beim Oeffnen eines
     Projekts, nur kuerzer getaktet. */
  const FS_DECKEN = 300;   // bis die Blende zu ist
  const FS_HALTEN = 260;   // wie lange sie zu bleibt, waehrend umgebaut wird

  function vollbild(stage, frame, btn) {
    const wrap = stage.closest('.stage-wrap');
    if (!wrap) { btn.hidden = true; return; }

    const oben = document.createElement('div');
    const unten = document.createElement('div');
    oben.className = 'fs-bar fs-top';
    unten.className = 'fs-bar fs-bottom';
    oben.setAttribute('aria-hidden', 'true');
    unten.setAttribute('aria-hidden', 'true');
    wrap.appendChild(oben);
    wrap.appendChild(unten);

    let laeuft = false;
    let warDrin = false;

    function drin() {
      return document.fullscreenElement === wrap || wrap.classList.contains('fs-ersatz');
    }

    function aufblenden() {
      /* Der Player wird neu eingepasst, SOLANGE die Blende noch zu ist. Danach
         waere der Sprung von der alten auf die neue Groesse sichtbar. */
      passeBuehne(wrap, stage, drin());
      fitFrame(stage, frame, UEBERZOOM);
      setTimeout(function () {
        passeBuehne(wrap, stage, drin());
        fitFrame(stage, frame, UEBERZOOM);
        wrap.classList.remove('fs-zu');
        setzeZeichen(btn, drin() ? 'zurueck' : 'vollbild',
                     drin() ? 'Vollbild verlassen (Taste F)' : 'Vollbild (Taste F)', false);
        btn.setAttribute('aria-pressed', drin() ? 'true' : 'false');
        laeuft = false;
      }, FS_HALTEN);
    }

    function ersatz(an) {
      wrap.classList.toggle('fs-ersatz', an);
      aufblenden();
    }

    function umschalten() {
      if (laeuft) return;
      if (wrap._grossWeg) wrap._grossWeg(false);
      laeuft = true;
      wrap.classList.add('fs-zu');

      if (wrap.classList.contains('fs-ersatz')) {
        setTimeout(function () { ersatz(false); }, FS_DECKEN);
        return;
      }
      if (document.fullscreenElement === wrap) {
        try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); }
        catch (e) {}
        if (document.exitFullscreen) document.exitFullscreen();
        return;                       // weiter geht es in gewechselt()
      }

      /* Der Aufruf bleibt bewusst genau hier, direkt in der Verarbeitung des
         Klicks. Eine Vollbildanfrage aus einem spaeteren Zeitgeber heraus gilt
         dem Browser nicht mehr als vom Nutzer ausgeloest und wird abgelehnt.
         Die Blende faehrt deshalb parallel zum Umschalten zu, nicht davor --
         und weil sie dafuer nur 300 ms braucht, ist sie geschlossen, bevor der
         Browser seinen eigenen Uebergang beendet hat. */
      let p = null;
      if (document.fullscreenEnabled && wrap.requestFullscreen) {
        try { p = wrap.requestFullscreen(); } catch (e) { p = null; }
      }
      /* Ein 16:9-Film auf einem hochkant gehaltenen Telefon kann hoechstens
         ein Viertel der Flaeche fuellen -- der Rest ist zwangslaeufig schwarz.
         Wo das Geraet es zulaesst, wird deshalb ins Querformat gedreht. Das
         geht nur im Vollbild und nur auf Android; auf dem iPhone gibt es die
         Sperre nicht, dort passiert schlicht nichts. */
      if (p && p.then && screen.orientation && screen.orientation.lock) {
        p.then(function () {
          try {
            const q = screen.orientation.lock('landscape');
            if (q && q.catch) q.catch(function () {});
          } catch (e) {}
        }, function () {});           // Ablehnung behandelt p.catch darunter
      }
      if (p && p.catch) p.catch(function () { setTimeout(function () { ersatz(true); }, FS_DECKEN); });
      else if (!p) setTimeout(function () { ersatz(true); }, FS_DECKEN);
    }

    function gewechselt() {
      const jetzt = document.fullscreenElement === wrap;
      if (jetzt === warDrin) return;          // betrifft eine andere Flaeche
      warDrin = jetzt;
      aufblenden();
    }

    document.addEventListener('fullscreenchange', gewechselt);
    document.addEventListener('webkitfullscreenchange', gewechselt);
    btn.addEventListener('click', umschalten);

    /* Drehen des Geraets und das Ein- oder Ausfahren der Adressleiste aendern
       die Flaeche, ohne dass ein Vollbildwechsel gemeldet wird. */
    function neuMessen() {
      if (!drin()) return;
      passeBuehne(wrap, stage, true);
      fitFrame(stage, frame, UEBERZOOM);
    }
    window.addEventListener('resize', neuMessen);
    function gedreht() {
      neuMessen();
      setTimeout(neuMessen, 260);     // manche Geraete melden zu frueh
    }
    window.addEventListener('orientationchange', gedreht);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', neuMessen);
    wrap._fsMess = neuMessen;

    // Damit Escape und das Schliessen des Projekts hier herankommen.
    wrap._fsUm = umschalten;
    wrap._fsAb = function () {
      document.removeEventListener('fullscreenchange', gewechselt);
      document.removeEventListener('webkitfullscreenchange', gewechselt);
      window.removeEventListener('resize', wrap._fsMess);
      window.removeEventListener('orientationchange', gedreht);
      if (window.visualViewport) window.visualViewport.removeEventListener('resize', wrap._fsMess);
      wrap.classList.remove('fs-zu', 'fs-ersatz');
      stage.style.width = ''; stage.style.height = '';
      oben.remove();
      unten.remove();
      wrap._fsUm = null;
      wrap._fsAb = null;
    };
  }

  /* Zeichen fuer die Leiste im Player. Inline, damit kein weiterer Ladevorgang
     noetig ist, und einfarbig ueber currentColor -- so folgt der Schweberzustand
     der Schrift statt eigener Regeln. */
  const ZEICHEN = {
    pause:    'M9 5v14M15 5v14',
    play:     'M7 4.5v15l13-7.5z',
    ton:      'M4 9v6h4l5 4V5L8 9H4zM16.5 8.8a4.5 4.5 0 010 6.4M19.4 6a8.5 8.5 0 010 12',
    stumm:    'M4 9v6h4l5 4V5L8 9H4zM17 9.5l4.5 5M21.5 9.5l-4.5 5',
    vollbild: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
    zurueck:  'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5'
  };
  function zeichen(name, gefuellt) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('aria-hidden', 'true');
    s.setAttribute('fill', gefuellt ? 'currentColor' : 'none');
    s.setAttribute('stroke', gefuellt ? 'none' : 'currentColor');
    s.setAttribute('stroke-width', '1.6');
    s.setAttribute('stroke-linecap', 'round');
    s.setAttribute('stroke-linejoin', 'round');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', ZEICHEN[name]);
    s.appendChild(p);
    return s;
  }
  /* Beschriftung bleibt erhalten -- sie ist jetzt nur nicht mehr zu sehen,
     sondern steht als Name der Schaltflaeche fuer Vorlesegeraete da. */
  function setzeZeichen(btn, name, text, gefuellt) {
    btn.textContent = '';
    btn.appendChild(zeichen(name, gefuellt));
    btn.setAttribute('aria-label', text);
    btn.title = text;
  }

  function mountVideo(viewer) {
    const stage = viewer.querySelector('.viewer-stage');
    if (!stage) return;
    const id = (stage.dataset.yt || '').trim();
    if (!id || stage.querySelector('iframe')) return;

    // Echtes Format des Films -- damit von YouTube eingebackene Balken
    // ausserhalb der sichtbaren Flaeche landen.
    stage.style.setProperty('--ar', (stage.dataset.ar || '1.778'));
    // auch an der Huelle: das Telefon quer begrenzt sie danach (siehe CSS)
    if (stage.parentElement) stage.parentElement.style.setProperty('--ar', (stage.dataset.ar || '1.778'));

    const frame = document.createElement('iframe');
    frame.src = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(id) + '?' + ytParams(id);
    frame.title = viewer.querySelector('h2') ? viewer.querySelector('h2').textContent : 'Film';
    frame.allow = 'autoplay; encrypted-media; picture-in-picture';
    frame.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    // Nicht per Tab erreichbar: im Player wirken Escape, Leertaste und F nicht.
    frame.tabIndex = -1;
    stage.appendChild(frame);
    registerFit(stage, frame, UEBERZOOM);
    stage._player = watchPlayer(frame, {
      onShow: function () {
        stage.classList.add('is-playing');
        // Waehrend der Abdeckung lief der Film stumm.
        if (!muted) { ytCommand(frame, 'unMute'); ytCommand(frame, 'setVolume', [100]); }
      },
      onCover: function () { stage.classList.remove('is-playing'); },
      onFehler: function () {
        stage.classList.add('ist-fehler');
        if (stage.querySelector('.stage-hinweis')) return;
        const h = document.createElement('p');
        h.className = 'stage-hinweis';
        h.textContent = 'Der Film lässt sich gerade nicht laden. ';
        const a = document.createElement('a');
        a.href = 'https://www.youtube.com/watch?v=' + encodeURIComponent(id);
        a.target = '_blank'; a.rel = 'noopener';
        a.textContent = 'Auf YouTube ansehen';
        h.appendChild(a);
        stage.appendChild(h);
      },
      onHide: function () {
        // Zurueck aufs Standbild -- so bleiben Abspann-Vorschlaege verdeckt.
        stage.classList.remove('is-playing');
        stage._ende = true;
        stage.classList.add('steht');
        if (stage._playBtn) setzeZeichen(stage._playBtn, 'play', 'Erneut abspielen', true);
      }
    });

    const ui = document.createElement('div');
    ui.className = 'stage-ui';
    const playBtn = document.createElement('button');
    playBtn.className = 'stage-btn';
    playBtn.type = 'button';
    setzeZeichen(playBtn, 'pause', 'Pause (Leertaste)', false);

    const soundBtn = document.createElement('button');
    soundBtn.className = 'stage-btn';
    soundBtn.type = 'button';
    setzeZeichen(soundBtn, 'stumm', 'Ton an', false);

    const fsBtn = document.createElement('button');
    fsBtn.className = 'stage-btn';
    fsBtn.type = 'button';
    setzeZeichen(fsBtn, 'vollbild', 'Vollbild (Taste F)', false);

    stage._playBtn = playBtn;
    let playing = true;
    let muted = true;
    playBtn.addEventListener('click', function () {
      // Nach dem Ende: von vorn, dabei die Startanzeige erneut aussitzen.
      if (stage._ende && stage._player) {
        stage._ende = false;
        stage._player.replay();
        playing = true;
        stage.classList.remove('steht');
        setzeZeichen(playBtn, 'pause', 'Pause (Leertaste)', false);
        return;
      }
      playing = !playing;
      if (playing) stage._player.weiter();
      else stage._player.halt();
      stage.classList.toggle('steht', !playing);
      if (playing) setzeZeichen(playBtn, 'pause', 'Pause (Leertaste)', false);
      else setzeZeichen(playBtn, 'play', 'Abspielen (Leertaste)', true);
    });

    const hinweis = document.createElement('button');
    hinweis.className = 'ton-hinweis';
    hinweis.type = 'button';
    hinweis.appendChild(zeichen('stumm', false));
    hinweis.appendChild(document.createTextNode('Mit Ton ansehen'));
    hinweis.addEventListener('click', function () { if (muted) soundBtn.click(); });

    soundBtn.addEventListener('click', function () {
      muted = !muted;
      stage.classList.add('ton-gewaehlt');   // Hinweis danach nie wieder
      // Waehrend der Abdeckung nach dem Fortsetzen bleibt er stumm, bis er
      // wieder zu sehen ist -- sonst hoerte man den Vorlauf doppelt.
      if (muted || !stage._player || !stage._player.deckt()) {
        ytCommand(frame, muted ? 'mute' : 'unMute');
        if (!muted) ytCommand(frame, 'setVolume', [100]);
      }
      setzeZeichen(soundBtn, muted ? 'stumm' : 'ton',
                   muted ? 'Ton an' : 'Ton aus', false);
    });

    const laden = document.createElement('div');
    laden.className = 'stage-laedt';
    laden.setAttribute('aria-hidden', 'true');
    stage.appendChild(laden);

    vollbild(stage, frame, fsBtn);

    ui.appendChild(playBtn);
    ui.appendChild(soundBtn);
    ui.appendChild(fsBtn);
    stage.appendChild(ui);
    stage.appendChild(hinweis);
    stage.classList.add('has-video');
    /* Die Leiste kommt mit jeder Bewegung des Zeigers ueber dem Film und
       jedem Tippen; einmal je Buehne angemeldet (sie bleibt, der Film wird
       bei jedem Oeffnen neu eingehaengt). */
    const wrap = stage.closest('.stage-wrap') || stage;
    if (!wrap._leisteAn) {
      wrap._leisteAn = true;
      /* Mit dem Finger laenger (3 s): es gibt kein Ueberfahren, das sie
         zurueckholt. */
      ['pointermove', 'pointerdown'].forEach(function (t) {
        wrap.addEventListener(t, function (e) { if (stage.classList.contains('has-video')) leisteZeigen(stage, e.pointerType === 'mouse' ? 1600 : 3000); }, { passive: true });
      });
      /* Nur fuer die Maus: beim Finger meldet der Browser nach jedem
         Loslassen "verlassen" -- die Leiste verschwand damit sofort wieder,
         am Handy und iPad sah man sie praktisch nie. */
      wrap.addEventListener('pointerleave', function (e) {
        if (e.pointerType !== 'mouse') return;
        const u = stage.querySelector('.stage-ui');
        if (u) u.classList.remove('sichtbar');
      });
    }
  }

  function unmountVideo(viewer) {
    const stage = viewer.querySelector('.viewer-stage');
    if (!stage) return;
    if (stage._player) { stage._player.stop(); stage._player = null; }
    stage._playBtn = null;
    stage._ende = false;
    const frame = stage.querySelector('iframe');
    if (frame) { ytCommand(frame, 'stopVideo'); frame.remove(); }
    const ui = stage.querySelector('.stage-ui');
    if (ui) ui.remove();
    const tonHinweis = stage.querySelector('.ton-hinweis');
    if (tonHinweis) tonHinweis.remove();
    const laden = stage.querySelector('.stage-laedt');
    if (laden) laden.remove();
    const hinweis = stage.querySelector('.stage-hinweis');
    if (hinweis) hinweis.remove();
    stage.classList.remove('ist-fehler', 'steht', 'ton-gewaehlt');
    const wrap = stage.closest('.stage-wrap');
    if (wrap && wrap._fsAb) wrap._fsAb();
    stage.classList.remove('has-video', 'is-playing');
    for (let i = fitted.length - 1; i >= 0; i--) {
      if (fitted[i][0] === stage) fitted.splice(i, 1);
    }
  }

  let perAdresse = false;
  function openProject(trigger) {
    /* Nach dem Schliessen ist die Startseite schon zu sehen, waehrend die
       Blende noch aufgeht -- ein Klick in dieser Zeit wird gemerkt und
       danach ausgefuehrt, statt still verloren zu gehen. */
    if (busy) { if (!current) spaeter = trigger; return; }
    const viewer = document.getElementById(trigger.dataset.viewer);
    if (!viewer) return;
    /* "direkt" kommt von der Projektschau: von dort aus startet der Film
       fensterfuellend, die Projektseite liegt darunter (siehe grossStarten). */
    const direkt = perAdresse || trigger.dataset.direkt === '1';
    perAdresse = false;
    busy = true; oeffnet = true; zuNachOeffnen = false;
    current = viewer;
    adresseSetzen(viewer);
    /* Solange die Projektansicht offen ist, ist die Startseite fuer Tastatur
       und Screenreader nicht da (inert): Tab bleibt in der Ansicht, statt in
       der unsichtbaren Seite dahinter zu landen. Beim Schliessen kehrt der
       Fokus dorthin zurueck, von wo aus sie geoeffnet wurde. */
    oeffner = document.activeElement !== body ? document.activeElement : trigger;
    page.inert = true;

    // Farbwelt des Projekts uebernehmen -- die Blende ist nicht schwarz,
    // sondern faehrt bereits im Ton des Films zu.
    const tone = getComputedStyle(viewer).getPropertyValue('--p-bg').trim();
    body.style.setProperty('--lb-color', tone || '#07090b');

    /* Eigener Tab-Titel je Projekt: sonst hiessen Lesezeichen und
       Verlaufseintraege auf "#the-same-gray" genauso wie die Startseite. */
    const kopf = viewer.querySelector('h2');
    if (kopf) document.title = kopf.textContent.trim() + ' — LXR Films';

    /* Der Film haengt ab hier drin, also BEVOR die Blende zufaehrt statt erst
       danach. Das sind 900 ms Vorsprung beim Laden, die vorher ungenutzt
       verstrichen sind. Sichtbar wird dadurch nichts: die Ansicht steht auf
       Deckkraft 0 und nimmt keine Klicks an (siehe CSS). Sie muss aber aus dem
       "hidden" heraus, weil eine Buehne ohne Groesse sich nicht ausmessen und
       der Player sich nicht einpassen laesst. */
    viewer.hidden = false;
    mountVideo(viewer);

    // 1) Restliche Seite blendet aus, Blende faehrt zu
    page.classList.add('is-hidden');
    body.classList.add('lb-shut');

    setTimeout(function () {
      // 2) Hinter der geschlossenen Blende wird umgebaut
      body.classList.add('is-viewing');
      viewer.hidden = false;
      void viewer.offsetWidth;               // Reflow erzwingen, damit die Transition greift
      viewer.classList.add('is-active');

      /* Sobald die Projektseite voll deckt (nach ihrer Blende von 0,7 s),
         ruht die Startseite darunter: Korn, Sterne und Dither (siehe CSS)
         und der Hero-Film, der sonst unsichtbar weiterliefe. */
      clearTimeout(ruheZeit);
      ruheZeit = setTimeout(function () {
        if (current !== viewer) return;
        body.classList.add('bg-ruht');
        if (heroVideo && !heroVideo.paused) { heroVideo.pause(); heroPausiert = true; }
      }, 800);

      // 3) Blende oeffnet nur bis zum schmalen Rahmen und bleibt dort stehen
      body.classList.remove('lb-shut');
      body.classList.add('lb-framed');

      viewer.querySelectorAll('.aura-host').forEach(buildAura);
      viewer.querySelector('.viewer-scroll').scrollTop = 0;

      /* Jetzt, hinter der gerade aufgehenden Blende, gross starten (siehe
         grossStarten): der Film fuellt das Fenster, beim ersten Scrollen
         gleitet er an seinen Platz. Frueher ging es hier ins echte Vollbild
         -- das lehnten Browser ab, weil die Anfrage 900 ms nach dem Klick
         nicht mehr als vom Nutzer ausgeloest galt, und man sah den Film
         klein auf der Projektseite. Ohne Film bleibt es bei der Projektseite. */
      if (direkt) {
        const wrap = viewer.querySelector('.stage-wrap');
        const stage = viewer.querySelector('.viewer-stage');
        if (wrap && stage && stage.classList.contains('has-video')) grossStarten(viewer);
      }

      setTimeout(function () {
        busy = false; oeffnet = false;
        if (zuNachOeffnen) { zuNachOeffnen = false; schliessen(); return; }
        /* Der Fokus kommt auf den Titel, nicht auf "Schliessen": Vorlesegeraete
           beginnen so oben, und die Leertaste haelt den Film an, statt die
           Ansicht gleich wieder zu schliessen. */
        const titel = viewer.querySelector('.viewer-head h2');
        if (titel) { titel.tabIndex = -1; titel.focus({ preventScroll: true }); }
      }, FRAME_MS);
    }, SHUT_MS);
  }

  /* Aus der Projektschau ("Ansehen") startet der Film gross: die Buehne
     fuellt das ganze Fenster, schwarz um den Film -- wie der Hero-Film oben
     auf der Startseite. Beim ersten Scrollen gleitet er an seinen Platz auf
     der Projektseite, und darunter kommt der Rest. */
  function grossStarten(viewer) {
    const sc = viewer.querySelector('.viewer-scroll');
    const wrap = viewer.querySelector('.stage-wrap');
    const stage = viewer.querySelector('.viewer-stage');
    const frame = stage && stage.querySelector('iframe');
    if (!sc || !wrap || !stage || !frame) return;
    let an = true, tY = null;
    function leeren() {
      wrap.style.marginTop = ''; wrap.style.marginLeft = '';
      wrap.style.width = ''; wrap.style.height = '';
    }
    function messen() {
      if (!an) return;
      leeren();
      /* Gemessen gegen den Anfang der Bildlaufflaeche. Die Projektseite
         gleitet beim Oeffnen noch 16 px nach oben -- diese Verschiebung
         wird herausgerechnet, sonst stuende der Film danach zu hoch. */
      const r = wrap.getBoundingClientRect(), s = sc.getBoundingClientRect();
      const inner = wrap.parentElement;
      let dy = 0;
      try { const t = getComputedStyle(inner).transform; if (t && t !== 'none') dy = new DOMMatrix(t).m42; } catch (e) {}
      wrap.style.marginTop = (s.top + sc.clientTop - sc.scrollTop - (r.top - dy)).toFixed(1) + 'px';
      wrap.style.marginLeft = (s.left + sc.clientLeft - r.left).toFixed(1) + 'px';
      wrap.style.width = sc.clientWidth + 'px';
      wrap.style.height = sc.clientHeight + 'px';
      passeBuehne(wrap, stage, true);
      fitFrame(stage, frame, UEBERZOOM);
    }
    /* Die erste Bewegung nach unten setzt nur den Film an seinen Platz und
       scrollt die Seite nicht gleich mit -- sonst kaeme er oben angeschnitten
       an. Danach scrollt alles ganz normal. */
    function rad(e) { if (e.deltaY > 0) { if (e.cancelable) e.preventDefault(); weg(true); } }
    function fingerAn(e) { tY = e.touches[0].clientY; }
    function finger(e) {
      if (tY !== null && tY - e.touches[0].clientY > 8) {
        if (e.cancelable) e.preventDefault();
        // Der Rest dieses Wischens scrollt auch nicht mit, erst das naechste.
        function halten(f) { if (f.cancelable) f.preventDefault(); }
        function los() {
          sc.removeEventListener('touchmove', halten);
          sc.removeEventListener('touchend', los); sc.removeEventListener('touchcancel', los);
        }
        sc.addEventListener('touchmove', halten, { passive: false });
        sc.addEventListener('touchend', los); sc.addEventListener('touchcancel', los);
        weg(true);
      }
    }
    function rollt() { if (sc.scrollTop > 6) weg(true); }
    function taste(e) {
      if (current === viewer && ['ArrowDown', 'PageDown', 'End'].indexOf(e.key) >= 0) { e.preventDefault(); weg(true); }
    }
    function aus() {
      sc.removeEventListener('wheel', rad);
      sc.removeEventListener('touchstart', fingerAn);
      sc.removeEventListener('touchmove', finger);
      sc.removeEventListener('scroll', rollt);
      document.removeEventListener('keydown', taste);
      window.removeEventListener('resize', messen);
      wrap._grossWeg = null;
    }
    function weg(sanft) {
      if (!an) return;
      an = false;
      aus();
      const a = stage.getBoundingClientRect();
      wrap.classList.remove('gross');
      leeren();
      passeBuehne(wrap, stage, false);
      if (frame.isConnected) fitFrame(stage, frame, UEBERZOOM);
      if (!sanft || reducedMotion) return;
      /* Die Buehne springt an ihren Platz und wird von dort aus so
         verschoben und vergroessert, dass sie genau so dasteht wie eben --
         dann gleitet sie zurueck, und das Schwarz drumherum blendet aus. */
      sc.scrollTop = 0;
      const b = stage.getBoundingClientRect();
      if (!b.width) return;
      const schwarz = document.createElement('div');
      schwarz.className = 'gross-schwarz';
      schwarz.setAttribute('aria-hidden', 'true');
      sc.appendChild(schwarz);
      wrap.classList.add('gleitet');
      stage.style.transformOrigin = '0 0';
      stage.style.transform = 'translate(' + (a.left - b.left).toFixed(1) + 'px, ' + (a.top - b.top).toFixed(1) + 'px) scale(' + (a.width / b.width).toFixed(4) + ')';
      void stage.offsetWidth;
      stage.style.transition = 'transform 0.9s var(--ease)';
      stage.style.transform = '';
      schwarz.classList.add('weg');
      setTimeout(function () {
        schwarz.remove();
        wrap.classList.remove('gleitet');
        stage.style.transition = ''; stage.style.transformOrigin = '';
        /* Kam der Anstoss von der Tab-Taste, stand der Fokus schon auf einem
           Element weiter unten -- das 'scrollTop = 0' oben schob es wieder
           aus dem Bild. Jetzt, wo der Film steht, dorthin zurueck. */
        const f = document.activeElement;
        if (f && f !== sc && sc.contains(f) && !f.matches('.viewer-head h2')) {
          const r = f.getBoundingClientRect(), s = sc.getBoundingClientRect();
          if (r.bottom > s.bottom || r.top < s.top) f.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
      }, 1000);
    }
    wrap.classList.add('gross');
    messen();
    sc.addEventListener('wheel', rad, { passive: false });
    sc.addEventListener('touchstart', fingerAn, { passive: true });
    sc.addEventListener('touchmove', finger, { passive: false });
    sc.addEventListener('scroll', rollt, { passive: true });
    document.addEventListener('keydown', taste);
    window.addEventListener('resize', messen);
    wrap._grossWeg = weg;
  }

  function closeProject() {
    if (busy || !current) return;
    const viewer = current;
    /* Erst aus dem Vollbild heraus. Sonst bliebe die Buehne allein im Bild
       stehen, waehrend die Projektansicht dahinter schon verschwindet. */
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(function () {});
    }
    busy = true;

    // Die Startseite wacht auf, bevor die Projektseite auszublenden beginnt.
    clearTimeout(ruheZeit);
    body.classList.remove('bg-ruht');
    if (heroPausiert) {
      heroPausiert = false;
      if (heroImBild) { const p = heroVideo.play(); if (p && p.catch) p.catch(function () {}); }
    }

    // Blende wieder zu ...
    unmountVideo(viewer);   // Ton darf nicht weiterlaufen
    document.title = SEITENTITEL;
    body.classList.remove('lb-framed');
    body.classList.add('lb-shut');
    viewer.classList.remove('is-active');

    setTimeout(function () {
      const gw = viewer.querySelector('.stage-wrap');
      if (gw && gw._grossWeg) gw._grossWeg(false);
      viewer.hidden = true;
      page.inert = false;
      page.classList.remove('is-hidden');
      body.classList.remove('is-viewing');
      if (oeffner && oeffner.isConnected && oeffner.focus) oeffner.focus({ preventScroll: true });
      oeffner = null;
      // ... und dann ganz raus, zurueck zum normalen Seitenformat
      body.classList.remove('lb-shut');
      current = null;
      try { history.scrollRestoration = 'auto'; } catch (e) {}
      setTimeout(function () {
        busy = false;
        if (spaeter) { const t = spaeter; spaeter = null; openProject(t); }
      }, FRAME_MS);
    }, EXIT_MS);
  }

  /* ---------- Tastatur ----------
     Die Buehne haengt sonst ganz an der Maus: die Bedienleiste zeigt sich beim
     Ueberfahren, und gedrueckt wird mit dem Zeiger. Bei offener Projektansicht
     gehen Vollbild und Abspielen deshalb auch ueber die Tastatur.
     Weil die Leiste ohne Zeiger unsichtbar bleibt, blendet sie sich nach jedem
     Tastendruck kurz ein -- sonst gaebe es keine Rueckmeldung. */
  let leisteZeit = null;
  function leisteZeigen(stage, ms) {
    const ui = stage.querySelector('.stage-ui');
    if (!ui) return;
    const wrap = stage.closest('.stage-wrap');
    ui.classList.add('sichtbar');
    if (wrap) wrap.classList.remove('ruhig');
    clearTimeout(leisteZeit);
    leisteZeit = setTimeout(function () {
      ui.classList.remove('sichtbar');
      // Im Vollbild verschwindet mit der Leiste auch der Zeiger (nicht, solange der Film steht)
      if (wrap && !stage.classList.contains('steht') && (document.fullscreenElement === wrap || wrap.classList.contains('fs-ersatz'))) wrap.classList.add('ruhig');
    }, ms || 2200);
  }

  document.addEventListener('keydown', function (e) {
    if (!current || e.ctrlKey || e.metaKey || e.altKey || !e.key) return;
    const ziel = e.target;
    if (ziel && (ziel.tagName === 'INPUT' || ziel.tagName === 'TEXTAREA'
                 || ziel.isContentEditable)) return;

    const stage = current.querySelector('.viewer-stage');
    if (!stage || !stage.classList.contains('has-video')) return;
    const taste = e.key.toLowerCase();

    if (taste === 'f') {
      const wrap = current.querySelector('.stage-wrap');
      if (wrap && wrap._fsUm) {
        e.preventDefault();
        wrap._fsUm();
        leisteZeigen(stage);
      }
      return;
    }

    /* Leertaste und Eingabe bedienen eine Schaltflaeche, auf der der Fokus
       steht, bereits von sich aus -- dann hier nichts tun, sonst liefe beides
       gleichzeitig. */
    const aufKnopf = document.activeElement && document.activeElement.closest
                     && document.activeElement.closest('.stage-ui, .viewer-close');
    // Fuellt eine Reisekarte den Schirm, gehoert die Leertaste ihr (naechste Station).
    if (taste === ' ' && current.classList.contains('karte-deckt')) return;
    if ((taste === ' ' || taste === 'k') && !aufKnopf) {
      e.preventDefault();          // sonst scrollt die Leertaste die Ansicht
      if (stage._playBtn) stage._playBtn.click();
      leisteZeigen(stage);
    }
  });

  // Gilt fuer die Projektliste und fuer die Verweise in den Bildunterschriften.
  document.querySelectorAll('[data-viewer]').forEach(function (trigger) {
    trigger.addEventListener('click', function () { openProject(trigger); });

    /* Das Standbild der Buehne steht auf "lazy" und laedt daher erst, wenn die
       Ansicht aufgeht -- also genau in dem Moment, in dem es gebraucht wird.
       Wer mit dem Zeiger ueber eine Karte faehrt oder sie antabbt, hat es
       danach schon liegen. Kostet nichts fuer alle, die das nie tun. */
    let warm = false;
    function vorwaermen() {
      if (warm) return;
      warm = true;
      const v = document.getElementById(trigger.dataset.viewer);
      const img = v && v.querySelector('.viewer-stage img');
      if (img) img.loading = 'eager';
    }
    trigger.addEventListener('pointerenter', vorwaermen);
    trigger.addEventListener('focus', vorwaermen);
  });
  /* Fester Schliessen-Knopf oben in jeder Projektansicht. */
  document.querySelectorAll('.viewer').forEach(function (v) {
    const unten = v.querySelector('.viewer-close');
    if (!unten) return;
    const oben = unten.cloneNode(true);
    oben.classList.add('viewer-x');
    v.appendChild(oben);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (e) {
        v.classList.toggle('unten-zu', e[e.length - 1].isIntersecting);
      }).observe(unten);
    }
  });
  document.querySelectorAll('.viewer-close').forEach(function (btn) {
    btn.addEventListener('click', schliessen);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || !current) return;
    /* Im Vollbild schliesst Escape zuerst das Vollbild, nicht das Projekt.
       Beim echten Vollbild erledigt das der Browser selbst und schickt den
       Tastendruck gar nicht erst an die Seite -- die Abfrage gilt also dem
       Ersatz auf Geraeten ohne Vollbild-Unterstuetzung. */
    const wrap = current.querySelector('.stage-wrap.fs-ersatz');
    if (wrap && wrap._fsUm) { wrap._fsUm(); return; }
    if (document.fullscreenElement) return;
    schliessen();
  });

  /* ---------- Adressen ----------
     Jedes Projekt hat eine eigene Adresse (#the-same-gray). Beim Oeffnen
     kommt sie als neuer Eintrag in den Verlauf: die Zurueck-Taste (auf dem
     Handy die wichtigste) schliesst dann das Projekt, statt die Seite zu
     verlassen, und ein geteilter Link oeffnet es direkt. */
  function kennung(viewer) {
    const h = viewer.querySelector('.viewer-head h2');
    return (h ? h.textContent : viewer.id).trim().toLowerCase()
      .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }
  function viewerZu(hash) {
    let k = '';
    try { k = decodeURIComponent((hash || '').replace(/^#/, '')); } catch (e) { return null; }
    if (!k) return null;
    const alle = document.querySelectorAll('.viewer');
    for (let i = 0; i < alle.length; i++) if (kennung(alle[i]) === k) return alle[i];
    return null;
  }
  function ohneHash() { return location.pathname + location.search; }
  function adresseSetzen(viewer) {
    if (!history.pushState) return;
    const k = '#' + kennung(viewer);
    if (location.hash === k) return;            // per Link oder Vorwaerts-Taste gekommen
    /* Beim Zurueckgehen (Schliessen) setzte der Browser die Seite sonst auf
       die Position im Klickmoment -- klickte man, waehrend die Seite noch
       glitt oder das Karussell einrastete, lief die Bewegung unter dem
       Projekt weiter, und nach dem Schliessen sprang die Seite zurueck bzw.
       das Karussell auf den naechsten Film. So bleibt sie, wo sie ist. Nach
       dem Schliessen wieder 'auto' (Neuladen behaelt die Position). */
    try { history.scrollRestoration = 'manual'; } catch (e) {}
    try { history.pushState({ lxr: viewer.id }, '', k); } catch (e) {}
  }
  /* Schliessen per Knopf oder Escape: steht der eigene Eintrag oben, geht es
     einen Schritt zurueck (popstate schliesst dann); kam man per Link, wird
     die Adresse nur bereinigt. */
  /* Escape oder Schliessen, waehrend das Projekt noch aufgeht: gemerkt und
     ausgefuehrt, sobald es offen ist -- sonst ging der Tastendruck still
     verloren und man musste ein zweites Mal druecken. */
  function schliessen() {
    if (oeffnet) { zuNachOeffnen = true; return; }
    if (busy || !current) return;
    if (history.state && history.state.lxr === current.id) { history.back(); return; }
    if (location.hash) { try { history.replaceState(null, '', ohneHash()); } catch (e) {} }
    closeProject();
  }
  function ausAdresse() {
    if (busy) { setTimeout(ausAdresse, 120); return; }
    const ziel = viewerZu(location.hash);
    if (current && current !== ziel) { closeProject(); if (ziel) setTimeout(ausAdresse, 120); return; }
    if (ziel && !current) {
      const t = document.querySelector('.card-trigger[data-viewer="' + ziel.id + '"]') ||
                document.querySelector('[data-viewer="' + ziel.id + '"]');
      if (t) openProject(t);
    }
  }
  window.addEventListener('popstate', ausAdresse);
  // Per Link mit Projektadresse gekommen: gleich oeffnen, der Film gross
  // wie aus der Projektschau (die Projektseite liegt darunter).
  if (viewerZu(location.hash)) { perAdresse = true; setTimeout(ausAdresse, 300); }

  /* ---------- Hero-Film und Umschalten ----------
     Der Film ist eine eigene Datei: er startet ohne Umweg, laeuft nahtlos in
     Schleife und bringt keine fremde Oberflaeche mit. Nachgemessen: ein
     YouTube-Embed blendet in JEDER Parameterkombination fuer rund drei
     Sekunden Titel, Kanalnamen und ein Pausensymbol ein -- und tut das bei
     jedem Schleifendurchlauf erneut. Deshalb liegt der Hero-Film hier selbst
     auf dem Server. Die Projektfilme bleiben bei YouTube: die werden bewusst
     angesehen, mit Ton, und muessen nicht endlos laufen. */
  const heroVideo = document.getElementById('heroVideo');
  const heroFrame = document.getElementById('heroFrame');
  const heroSection = document.getElementById('hero');
  const heroAura = document.getElementById('heroAura');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* Safari auf dem iPhone hielt sich nicht immer an object-fit: cover und zog
     das ganze 16:9-Bild ins Hochformat (Gesicht lang, Gras verschmiert). Darum
     bekommt das Videoelement selbst das Format des Films und die Groesse, die
     den Rahmen deckt -- dann sehen "cover" und "aufziehen" gleich aus. Der
     ResizeObserver meldet sich auch waehrend des Umschaltens Bild fuer Bild. */
  sicher('Hero-Zuschnitt', function () {
    if (!heroVideo || !heroFrame || !('ResizeObserver' in window)) return;
    const FORMAT = 16 / 9;
    function zuschneiden() {
      const w = heroFrame.clientWidth, h = heroFrame.clientHeight;
      if (!w || !h) return;
      const bw = Math.max(w, h * FORMAT) + 1, bh = bw / FORMAT;   // 1 px Ueberstand gegen Haarlinien
      const s = heroVideo.style;
      s.right = s.bottom = 'auto';
      s.width = bw + 'px'; s.height = bh + 'px';
      s.left = (w - bw) / 2 + 'px'; s.top = (h - bh) / 2 + 'px';
    }
    new ResizeObserver(zuschneiden).observe(heroFrame);
    zuschneiden();
  });

  sicher('Hero-Film', function () {
    if (heroVideo) {
      /* Welche Fassung: nach den Bildpunkten, die der Film am Anfang
         bildfuellend wirklich braucht (Fenster x Pixeldichte), nicht nach
         der Fensterbreite allein. Die grosse (11,5 Mbit/s) nur, wo mehr als
         2000 Punkte gebraucht werden (27", hochaufloesende Laptops, iPad);
         normale Laptops und Full-HD-Schirme die mittlere -- gleiche
         Aufloesung, 5 Mbit/s, im Bild bei 1:1 nicht zu unterscheiden, aber
         37 statt 86 MB. Schmale Fenster die kleine (720p, 1,5 Mbit/s). */
      const netz = navigator.connection || {};
      const dpr = window.devicePixelRatio || 1;
      const breit = window.innerWidth >= 900;
      const bedarf = Math.max(window.innerWidth, window.innerHeight * 16 / 9) * dpr;
      let stufe = netz.saveData ? 'sd' : !breit ? 'sd' : bedarf > 2000 ? 'hd' : 'mittel';
      /* Tablets und Telefone sind oft im Mobilfunk, und Safari verraet die
         Leitung nicht (navigator.connection fehlt). Dort wird vor dem Start
         gemessen: die ersten 1,5 MB, hoechstens 1,5 s lang, gezaehlt ab der
         Antwort (ohne die Wartezeit der Leitung). Ab 16 Mbit/s die grosse,
         ab 8 die mittlere, sonst die kleine. Telefone mit dichtem Schirm
         duerfen so bei schneller Leitung auf die mittlere: hochkant zeigt
         der Film anfangs nur einen schmalen Ausschnitt, die kleine wurde
         dort gut dreifach vergroessert und war weich. Meldet Android eine
         langsame Leitung, wird gar nicht erst gemessen. Bis dahin steht das
         Standbild. */
      const langsam = netz.effectiveType && netz.effectiveType !== '4g';
      const messen = !reducedMotion && !netz.saveData && matchMedia('(pointer: coarse)').matches
                     && window.fetch && window.AbortController && (breit || dpr >= 2);
      if (messen && langsam) stufe = 'sd';
      /* Schwache Rechner bekommen gleich den Sparmodus und die mittlere
         Fassung (1080p mit 5 statt 11,5 Mbit/s, einfacher zu entschluesseln --
         im Bild kaum ein Unterschied). Erkennbar sind sie nur grob: wenige
         Kerne oder wenig Speicher, Intel-HD/UHD-Grafik oder gar keine
         Grafikkarte. Alle anderen misst der Sparmodus unten im Betrieb. */
      if (!reducedMotion && matchMedia('(pointer: fine)').matches && schwachesGeraet()) sparen();
      function starten() {
        if (stufe === 'hd' && document.documentElement.classList.contains('leicht')) stufe = 'mittel';
        heroVideo.src = heroVideo.dataset[stufe];
        // Nach der Messung nur anlaufen, wenn der Hero noch zu sehen ist.
        if (!reducedMotion && (!messen || (heroImBild && !body.classList.contains('bg-ruht')))) {
          heroVideo.autoplay = true;
          const go = heroVideo.play();
          // Verweigert der Browser das Abspielen, bleibt einfach das Standbild
          // stehen -- das ist der erste Bildkader des Films, der Unterschied faellt
          // nicht auf.
          if (go && go.catch) { go.catch(function () {}); }
        }
      }
      // Bei reduzierter Bewegung ist der Film ausgeblendet: dann nichts laden.
      if (reducedMotion) {
        heroVideo.preload = 'none';
        /* Hier bleibt das Standbild stehen, statt dass der Film laeuft. Auf
           grossen Schirmen wirkte die 1280er Fassung weich -- dort die
           schaerfere (dasselbe Bild) nachladen und tauschen, sobald sie da ist. */
        if (heroFrame && heroFrame.offsetWidth * (window.devicePixelRatio || 1) > 1400) {
          const gross = new Image();
          gross.onload = function () { heroVideo.poster = gross.src; };
          gross.src = 'Images/web/hero-v4-poster-1920.jpg';
        }
      }
      else if (messen && !langsam) {
        const ab = new AbortController(), BYTES = 1500000;
        let t0 = performance.now();
        const frist = setTimeout(function () { ab.abort(); }, 1500);
        const ziel = breit ? stufe : 'mittel';
        fetch(heroVideo.dataset[ziel], { headers: { Range: 'bytes=0-' + (BYTES - 1) }, signal: ab.signal, cache: 'no-store' })
          .then(function (r) {
            t0 = performance.now();
            /* Selbst lesen und nach 1,5 MB aufhoeren -- falls ein Server die
               Bereichsangabe uebergeht und die ganze Datei schickt. */
            if (!r.body || !r.body.getReader) return r.arrayBuffer().then(function (b) { return b.byteLength; });
            const leser = r.body.getReader();
            let n = 0;
            function weiter() {
              return leser.read().then(function (x) {
                if (x.done) return n;
                n += x.value.byteLength;
                if (n >= BYTES) { ab.abort(); return n; }
                return weiter();
              });
            }
            return weiter();
          })
          .then(function (n) {
            const mbit = n * 8 / (Math.max(1, performance.now() - t0) / 1000) / 1e6;
            const voll = n >= BYTES * 0.9;
            stufe = voll && mbit >= 16 && ziel === 'hd' ? 'hd' : voll && mbit >= 8 ? 'mittel' : 'sd';
          }, function () { stufe = 'sd'; })
          .then(function () { clearTimeout(frist); starten(); });
      } else starten();
      /* Die grosse Fassung braucht rund 12 Mbit/s, die mittlere 5. Reicht die
         Leitung nicht und der Film bleibt zum Nachladen stehen, wird nach
         1,5 s an derselben Stelle eine Stufe kleiner gewechselt (gross ->
         mittel -> klein), danach nie wieder hinauf. Ein ruckelnder Film waere
         schlimmer als ein etwas weicherer. Ebenso bei vielen kurzen Haengern:
         Bei knapper Leitung (gemessen 8 Mbit/s) stockte die grosse Fassung
         jede Sekunde fuer einen Augenblick, nie 1,5 s am Stueck -- drei
         spuerbare Haenger (ab 0,25 s) binnen 8 s reichen deshalb auch.
         Gezaehlt wird erst 2,5 s nach einem Wechsel: Das Anlaufen ruckt
         ueberall, und der Wechsel selbst meldet schon "waiting". */
      {
        let haenger = null, stopps = [], seit = 0, ruhe = 0;
        function kleiner() {
          clearTimeout(haenger);
          stopps = []; seit = 0; ruhe = performance.now() + 2500;
          const jetzt = heroVideo.currentSrc;
          if (jetzt.indexOf(heroVideo.dataset.hd) >= 0) fassungWechseln(heroVideo.dataset.mittel);
          else if (jetzt.indexOf(heroVideo.dataset.mittel) >= 0) fassungWechseln(heroVideo.dataset.sd);
        }
        heroVideo.addEventListener('waiting', function () {
          if (performance.now() < ruhe) return;
          clearTimeout(haenger);
          seit = performance.now();
          haenger = setTimeout(kleiner, 1500);
        });
        heroVideo.addEventListener('playing', function () {
          clearTimeout(haenger);
          const t = performance.now();
          if (seit && t - seit >= 250) {
            stopps = stopps.filter(function (s) { return t - s < 8000; });
            stopps.push(t);
            if (stopps.length >= 3) kleiner();
          }
          seit = 0;
        });
      }
    }
  });

  /* ---------- Sparmodus ----------
     Auf Buero-Laptops ruckelte der Anfang: Film, Lichthof und zwei bewegte
     Kornlagen ueber dem ganzen Schirm muessen dort in jedem Bild neu
     verrechnet werden. Weiter unten auf der Seite ist weniger los. Erkannt
     wird das an den Bildzeiten selbst, solange der Hero zu sehen ist: liegen
     von den letzten 60 Bildern 9 deutlich ueber dem ueblichen Takt, schaltet
     die Seite einmal um (Korn ruhig, die Mischlage weg) und bleibt dabei.
     Verpasst der Film zugleich Bilder, kommt die mittlere Fassung. */
  function schwachesGeraet() {
    const kerne = navigator.hardwareConcurrency || 8;
    const speicher = navigator.deviceMemory || 8;
    if (kerne <= 4 || speicher <= 4) return true;
    try {
      const gl = document.createElement('canvas').getContext('webgl');
      if (!gl) return true;
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      const name = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
      const weg = gl.getExtension('WEBGL_lose_context');
      if (weg) weg.loseContext();
      return /SwiftShader|llvmpipe|Basic Render|Intel\(R\) (U)?HD Graphics/i.test(name);
    } catch (e) { return false; }
  }
  function fassungWechseln(src) {
    if (!heroVideo || !src || heroVideo.currentSrc.indexOf(src) >= 0) return;
    const t = heroVideo.currentTime, lief = !heroVideo.paused;
    heroVideo.src = src;
    /* Die Stelle laesst sich erst setzen, wenn die neue Datei ihre Laenge
       kennt -- vorher gesetzt, begann der Film wieder von vorn. */
    heroVideo.addEventListener('loadedmetadata', function () {
      if (t < heroVideo.duration) heroVideo.currentTime = t;
    }, { once: true });
    if (lief && !reducedMotion) heroVideo.play().catch(function () {});
  }
  function sparen() {
    document.documentElement.classList.add('leicht');
  }
  sicher('Sparmodus', function () {
    if (reducedMotion || !window.requestAnimationFrame) return;
    const zeiten = [];
    let vorher = 0, takt = 0, gemessen = 0, aus = false;
    function bild(t) {
      if (aus || document.documentElement.classList.contains('leicht')) {
        aus = true;
        if (heroVideo && heroVideo.getVideoPlaybackQuality && heroVideo.currentSrc.indexOf(heroVideo.dataset.hd) >= 0) {
          const q = heroVideo.getVideoPlaybackQuality();
          if (q.totalVideoFrames > 30 && q.droppedVideoFrames / q.totalVideoFrames > 0.05) fassungWechseln(heroVideo.dataset.mittel);
        }
        return;
      }
      /* Nur zaehlen, solange der Hero im Bild und die Seite sichtbar ist --
         sonst haette eine Pause im Hintergrund das Fenster verfaelscht.
         Solange er weg ist, nur alle 0,4 s nachsehen: vorher lief hier eine
         leere Schleife in jedem Bild weiter, die ganze Zeit, die man weiter
         unten las (gemessen 56 Aufrufe/s ohne jede Bewegung). */
      if (!heroImBild || document.hidden) { vorher = 0; setTimeout(function () { requestAnimationFrame(bild); }, 400); return; }
      if (vorher) {
        const dt = t - vorher;
        if (dt < 250) {
          zeiten.push(dt); gemessen++;
          if (zeiten.length > 60) zeiten.shift();
          /* Ueblicher Takt: das kuerzeste der ersten Bilder (60, 120 oder
             144 Hz). Lang ist, was mindestens 1,7 Takte und 26 ms braucht. */
          if (gemessen <= 30) takt = takt ? Math.min(takt, dt) : dt;
          else {
            const grenze = Math.max(26, takt * 1.7);
            let lang = 0;
            for (let i = 0; i < zeiten.length; i++) if (zeiten[i] > grenze) lang++;
            if (lang >= 9) {
              sparen();
              /* Der Film zeigt erst nach einem Moment, ob er mitkommt. */
              setTimeout(function () { requestAnimationFrame(bild); }, 1500);
              aus = true;
              return;
            }
          }
        }
      }
      vorher = t;
      // Nach rund 40 s mit sichtbarem Hero ist der Anfang vorbei.
      if (gemessen < 2400) requestAnimationFrame(bild);
    }
    /* Erst nach dem Laden: die ersten Bilder ruckeln ueberall, solange
       Schriften, Kacheln und der Film ankommen. */
    function los() { setTimeout(function () { requestAnimationFrame(bild); }, 1200); }
    if (document.readyState === 'complete') los(); else window.addEventListener('load', los);
  });

  /* Ausser Sicht ruht der Film: sonst laedt und dekodiert er unsichtbar
     weiter (gemessen am PC 33 MB in 20 s). 300 px Vorlauf, damit er schon
     wieder laeuft, wenn der Hero zurueck ins Bild kommt. Bei offener
     Projektseite regeln open-/closeProject den Film. */
  let heroImBild = true;
  sicher('Hero-Pause', function () {
    if (heroVideo && heroSection && !reducedMotion && 'IntersectionObserver' in window) {
      new IntersectionObserver(function (es) {
        heroImBild = es[es.length - 1].isIntersecting;
        heroSection.classList.toggle('ausser-sicht', !heroImBild);
        if (document.body.classList.contains('bg-ruht')) return;
        if (heroImBild) { const p = heroVideo.play(); if (p && p.catch) p.catch(function () {}); }
        else if (!heroVideo.paused) heroVideo.pause();
      }, { rootMargin: '300px 0px' }).observe(heroSection);
    }
  });

  /* Zwei Zustaende, kein Dazwischen: Beim ersten Scrollen schaltet der Film auf
     Seitenformat um und bleibt dort. Bewusst NICHT an den Scrollfortschritt
     gekoppelt -- ein mitwachsendes/mitschrumpfendes Video liest sich als
     Bedienelement, nicht als Schnitt. */
  let docked = false;
  function dockHero() {
    if (docked || !heroFrame) return;
    docked = true;
    heroFrame.classList.add('is-docked');
    heroSection.classList.add('is-docked');
    if (heroAura) heroAura.classList.add('on');
    window.removeEventListener('scroll', onFirstScroll);
    window.removeEventListener('wheel', dockHero);
    window.removeEventListener('touchmove', dockHero);
    window.removeEventListener('keydown', onDockKey);
  }
  function onFirstScroll() { if (window.scrollY > 6) dockHero(); }
  function onDockKey(e) {
    if (['ArrowDown', 'PageDown', 'End', ' ', 'Spacebar'].indexOf(e.key) !== -1) dockHero();
  }
  sicher('Hero-Rahmen', function () {
    if (heroFrame) {
      /* Mit Sprungziel auf einen Abschnitt (#projekte, #kontakt -- von Wer
         ich bin): gleich klein, bevor der Browser hinspringt. Sonst schrumpfte
         der Hero erst danach, am Handy um 321 px, und "Projekte" stand 320 px
         ueber dem oberen Rand. Projekt-Adressen haben kein Element dieses
         Namens und bleiben unberuehrt. */
      let ziel = null;
      try { ziel = location.hash.length > 1 && document.getElementById(decodeURIComponent(location.hash.slice(1))); } catch (e) {}
      if (ziel && heroSection.contains(ziel)) ziel = null;
      if (window.scrollY > 6 || reducedMotion || ziel) {
        // Seite kommt bereits gescrollt zurueck: dann ohne Bewegung direkt klein.
        // Am Handy faehrt auch der Hero selbst in der Hoehe -- beide anhalten.
        const t = heroFrame.style.transition, ts = heroSection.style.transition;
        heroFrame.style.transition = 'none';
        heroSection.style.transition = 'none';
        dockHero();
        void heroFrame.offsetWidth;
        heroFrame.style.transition = t;
        heroSection.style.transition = ts;
      } else {
        window.addEventListener('scroll', onFirstScroll, { passive: true });
        window.addEventListener('wheel', dockHero, { passive: true });
        window.addEventListener('touchmove', dockHero, { passive: true });
        window.addEventListener('keydown', onDockKey);
      }
    }
  });

  /* Lichthof: der laufende Film wird in ein 32x18 grosses Feld gezeichnet und
     per CSS stark unscharf hochgezogen. Die Farbe stammt damit wirklich aus dem
     Bild und nicht aus einer geschaetzten Palette. Der Aufwand pro Zeichnung
     ist verschwindend klein, deshalb reichen acht Bilder pro Sekunde. */
  sicher('Hero-Lichthof', function () {
    if (heroAura && heroVideo && !reducedMotion) {
      /* Das 32x18-Feld liegt jetzt abseits. Gezeigt wird eine Leinwand in
         einem Achtel der Anzeigegroesse, in die der fertig weichgezeichnete
         Schein gerechnet wird: dieselbe Kette wie vorher im CSS (hochziehen,
         70 px weich, Saettigung, Helligkeit), der Radius im selben Massstab
         verkleinert. Ausserhalb der Leinwand ist es durchsichtig -- genau wie
         beim CSS-Filter, der am Rand ebenfalls gegen Durchsichtig auslief. */
      const FEIN = 8;
      const feld = document.createElement('canvas');
      feld.width = 32; feld.height = 18;
      const fctx = feld.getContext('2d', { alpha: false });
      const ctx = heroAura.getContext('2d');
      const leinwandFilter = ctx && typeof ctx.filter === 'string';
      if (!leinwandFilter) heroAura.classList.add('css-weich');
      function passen() {
        if (!leinwandFilter) { heroAura.width = 32; heroAura.height = 18; return; }
        const w = Math.max(8, Math.round(heroAura.clientWidth / FEIN));
        const h = Math.max(8, Math.round(heroAura.clientHeight / FEIN));
        if (heroAura.width !== w || heroAura.height !== h) { heroAura.width = w; heroAura.height = h; }
      }
      passen();
      let auraTimer = null;
      /* Laeuft bewusst auch unter einer offenen Projektseite weiter: ohne das
         Nachzeichnen legt der Browser den angehaltenen Film still und braucht
         beim Zurueckkommen spuerbar lange, ihn wieder aufzunehmen (gemessen
         rund 2 s Stillstand der ganzen Seite). */
      function paintAura() {
        if (heroVideo.readyState >= 2 && heroVideo.videoWidth) {
          try {
            if (!leinwandFilter) { ctx.drawImage(heroVideo, 0, 0, 32, 18); return; }
            fctx.drawImage(heroVideo, 0, 0, 32, 18);
            ctx.clearRect(0, 0, heroAura.width, heroAura.height);
            ctx.filter = 'blur(' + (70 / FEIN) + 'px) saturate(2.8) brightness(1.58)';
            ctx.imageSmoothingEnabled = true;
            ctx.drawImage(feld, 0, 0, heroAura.width, heroAura.height);
          } catch (e) {}
        }
      }
      // Die Groesse haengt am Fenster (vw/vh) -- danach neu zuschneiden.
      window.addEventListener('resize', function () { passen(); paintAura(); });
      function auraOn() {
        if (auraTimer) return;
        paintAura();
        auraTimer = setInterval(paintAura, 125);
      }
      function auraOff() { if (auraTimer) { clearInterval(auraTimer); auraTimer = null; } }
      heroVideo.addEventListener('loadeddata', paintAura);
      // Nur zeichnen, solange der Hero ueberhaupt im Bild ist.
      if ('IntersectionObserver' in window) {
        new IntersectionObserver(function (es) {
          es.forEach(function (e) { e.isIntersecting ? auraOn() : auraOff(); });
        }, { threshold: 0 }).observe(heroSection);
      } else {
        auraOn();
      }
      document.addEventListener('visibilitychange', function () {
        document.hidden ? auraOff() : auraOn();
      });
    }
  });

  /* ---------- Kameraführung ----------
     Jeder Bildkasten bekommt einen inneren Rahmen, der beim Scrollen langsamer
     mitläuft als der Text davor (Dolly), und im Bild selbst eine sehr langsame
     Eigenbewegung. Beides sind getrennte Ebenen, damit sich die Transformationen
     nicht gegenseitig überschreiben. */
  const cam = [];

  function prepareMedia(box, speed, index) {
    const img = box.querySelector(':scope > img');
    if (!img || box.querySelector(':scope > .media-move')) return;

    const move = document.createElement('div');
    move.className = 'media-move';
    box.insertBefore(move, img);
    move.appendChild(img);

    if (!reducedMotion) {
      img.classList.add('drift');
      // Leicht unterschiedliche Dauern, damit die Bilder nicht im Gleichtakt atmen.
      img.style.setProperty('--drift', (46 + (index % 5) * 7) + 's');
      cam.push({ move: move, box: box, speed: speed });
    }
  }

  function updateCam() {
    const vh = window.innerHeight;
    for (let i = 0; i < cam.length; i++) {
      const item = cam[i];
      const r = item.box.getBoundingClientRect();
      if (r.bottom < -200 || r.top > vh + 200 || !r.height) continue;
      // Verschiebung relativ zur Bildschirmmitte, begrenzt auf den Überstand.
      const centre = r.top + r.height / 2 - vh / 2;
      const max = r.height * 0.028;   // muss unter dem Ueberstand von 3 % bleiben
      const shift = Math.max(-max, Math.min(max, -centre * item.speed));
      item.move.style.transform = 'translate3d(0,' + shift.toFixed(2) + 'px,0)';
    }
    camTicking = false;
  }

  let camTicking = false;
  function onCamScroll() {
    if (!camTicking) { camTicking = true; requestAnimationFrame(updateCam); }
  }

  let mediaIndex = 0;
  document.querySelectorAll('.hero-media').forEach(function (box) {
    prepareMedia(box, 0.14, mediaIndex++);
  });
  document.querySelectorAll('.viewer-stage').forEach(function (box) {
    prepareMedia(box, 0.10, mediaIndex++);
  });
  document.querySelectorAll('.viewer-grid > *').forEach(function (box) {
    prepareMedia(box, 0.07, mediaIndex++);
  });

  window.addEventListener('scroll', onCamScroll, { passive: true });
  window.addEventListener('resize', onCamScroll);
  // Die Projektansicht scrollt in einem eigenen Bereich -- der muss die Fahrt
  // ebenfalls auslösen, sonst stehen dort die Bilder still.
  document.querySelectorAll('.viewer-scroll').forEach(function (sc) {
    sc.addEventListener('scroll', onCamScroll, { passive: true });
  });
  updateCam();

  /* Weiche Blende beim Scrollen. Bild und Text gehen leicht versetzt auf,
     damit es wie eine Überblendung wirkt und nicht wie ein UI-Effekt. */
  const io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (!e.isIntersecting) return;
      const el = e.target;
      const delay = el.dataset.hold ? parseFloat(el.dataset.hold) : 0;
      // Ist das Bild darin noch nicht ganz da, blendet es erst danach auf.
      const bild = el.querySelector('img.laedt');
      function zeigen() { setTimeout(function () { el.classList.add('show'); }, delay); }
      if (bild) { bild.addEventListener('load', zeigen, { once: true }); bild.addEventListener('error', zeigen, { once: true }); }
      else zeigen();
      io.unobserve(el);
    });
  }, { threshold: 0.12 });

  /* Bilder erst zeigen, wenn sie ganz geladen sind: bei langsamer Leitung
     bauten sie sich sonst Zeile fuer Zeile auf (die Buehne der Projekt-
     seiten stand sekundenlang halb schwarz). */
  document.querySelectorAll('img').forEach(function (b) {
    if (b.complete) return;
    b.classList.add('laedt');
    function fertig() { b.classList.remove('laedt'); }
    b.addEventListener('load', fertig, { once: true });
    b.addEventListener('error', fertig, { once: true });
  });

  document.querySelectorAll('.reveal, .reveal-media').forEach(function (el) { io.observe(el); });
  /* Springt der Fokus (Tab) in etwas, das noch auf- oder erst noch
     eingeblendet wird: nicht aufs Bild warten und kurz aufblenden. */
  document.addEventListener('focusin', function (e) {
    const el = e.target.closest && e.target.closest('.reveal, .reveal-media');
    if (!el || getComputedStyle(el).opacity === '1') return;
    // Laeuft die lange Blende schon, uebernimmt sie die kurze Dauer nicht --
    // einmal ab- und wieder ansetzen, dann geht sie vom jetzigen Stand aus.
    el.classList.add('per-fokus');
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    io.unobserve(el);
  });

  /* ---------- Lichthof um Bilder und Filme ----------
     Statt eine Farbe zu schaetzen, wird das Bild selbst ein zweites Mal
     dahintergelegt: stark unscharf, etwas groesser, leicht gesaettigt. Der
     Schein traegt damit immer die echte Stimmung des jeweiligen Bildes.
     Genommen wird die kleinste Fassung aus dem srcset -- bei dieser Unschaerfe
     ist jede weitere Auflaesung verschenkte Ladezeit. */
  /* Liest die Farbe des Bildes einmal aus und legt daraus einen Farbverlauf an.
     Das Bild wird dafuer in ein 8x8 kleines Feld gezeichnet und gemittelt --
     einmalig, ein Sekundenbruchteil. Die Farbe stammt damit genauso aus dem
     Bild wie vorher, nur muss dafuer nicht in jedem Einzelbild eine riesige
     Kopie weichgezeichnet werden. */
  function glowFarbe(img) {
    const N = 16;
    const c = document.createElement('canvas');
    c.width = c.height = N;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    try { ctx.drawImage(img, 0, 0, N, N); } catch (e) { return null; }
    let d;
    try { d = ctx.getImageData(0, 0, N, N).data; } catch (e) { return null; }

    /* Die Farbe wird aus dem Bild GENOMMEN, nicht aus ihm gemittelt.
       Der Unterschied ist nicht akademisch. Das Titelbild zu "The South"
       besteht aus fuenf senkrechten Streifen mit voellig verschiedenen
       Motiven: blauer Himmel, Goldmosaik, tuerkiser Kanal, graue Felswand,
       Ziegelrot. Gemittelt ergibt das Grau (147,147,142) -- und Grau wurde
       anschliessend auf Zielhelligkeit hochgezogen, also fast Weiss
       (229,233,224). Eine Farbe, die in dem Bild an keiner Stelle vorkommt,
       und obendrein die hellste der ganzen Seite.
       Jetzt werden die Bildpunkte nach Farbton in zwoelf Faecher sortiert,
       gewichtet nach Buntheit und Helligkeit. Genommen wird das staerkste
       Fach, gemittelt wird nur darin. Das Ergebnis liegt damit immer auf einer
       Farbe, die im Bild tatsaechlich steht -- bei "The South" das Himmelblau
       (108,164,210) statt Weiss. */
    const FAECHER = 12;
    const eimer = {};
    for (let i = 0; i < d.length; i += 4) {
      const R = d[i], G = d[i + 1], B = d[i + 2];
      const hoch = R > G ? (R > B ? R : B) : (G > B ? G : B);
      if (!hoch) continue;
      const tief = R < G ? (R < B ? R : B) : (G < B ? G : B);
      const s = (hoch - tief) / hoch;
      /* Ein winziger Sockel (0,02), damit ein voellig unbuntes Bild nicht
         ohne Fach dasteht -- dann traegt eben das graue Fach. */
      const gew = Math.pow(s, 1.1) * (hoch / 255) + 0.02;

      // Farbton in Grad; unter 10 % Buntheit gilt der Punkt als unbunt.
      let k = -1;
      if (s >= 0.10) {
        const sp = hoch - tief;
        let h;
        if (hoch === R) h = ((G - B) / sp + 6) % 6;
        else if (hoch === G) h = (B - R) / sp + 2;
        else h = (R - G) / sp + 4;
        k = Math.floor(((h * 60) % 360) / (360 / FAECHER));
      }
      const e = eimer[k] || (eimer[k] = [0, 0, 0, 0]);
      e[0] += R * gew; e[1] += G * gew; e[2] += B * gew; e[3] += gew;
    }

    /* Genommen wird nicht das staerkste Fach, sondern das staerkste
       Dreierfenster -- ein Fach mit seinen beiden Nachbarn, im Kreis
       gerechnet. Der Grund ist ein Zaehlfehler, den das Einzelfach nicht
       bemerken kann: eine breite Farbe wird an einer Fachgrenze zerschnitten
       und verliert dann gegen eine schmalere, die zufaellig ganz in ein Fach
       faellt.
       Genau das ist bei "The South" passiert. Die warmen Toene -- Ziegel,
       Mosaikgold, Stein -- liegen dort zu 30 % im Fach Rot und zu 20 % im
       Fach Orange, zusammen also die halbe Bildflaeche. Der Himmel liegt
       geschlossen im Fach Cyan und kam damit auf 35 %. Das Einzelfach hat
       deshalb den Himmel gewaehlt und einen blauen Schein gesetzt, obwohl das
       Bild im Ganzen warm ist. Ueber das Fenster gerechnet stehen 51 % warm
       gegen 38 % kuehl, und der Schein wird ockerfarben.
       Bei den anderen drei Bildern aendert das Verfahren die Wahl nicht, es
       schaerft sie nur: die Nachbarfaecher ziehen den Ton dorthin, wo die
       Masse wirklich liegt. */
    const fach = [];
    for (let k = 0; k < FAECHER; k++) fach.push(eimer[k] || null);
    let besterK = -1, besteSumme = -1;
    for (let k = 0; k < FAECHER; k++) {
      let s = 0;
      for (let dk = -1; dk <= 1; dk++) {
        const f = fach[(k + dk + FAECHER) % FAECHER];
        if (f) s += f[3];
      }
      if (s > besteSumme) { besteSumme = s; besterK = k; }
    }
    let e = [0, 0, 0, 0];
    if (besteSumme > 0) {
      for (let dk = -1; dk <= 1; dk++) {
        const f = fach[(besterK + dk + FAECHER) % FAECHER];
        if (f) for (let i = 0; i < 4; i++) e[i] += f[i];
      }
    } else if (eimer[-1]) {
      e = eimer[-1];                       // voellig unbuntes Bild
    } else {
      return null;
    }
    let v = [e[0] / e[3], e[1] / e[3], e[2] / e[3]];

    /* Nur noch leicht nachsaettigen. Frueher stand hier der Faktor 1,85 --
       noetig, weil ein Mittelwert die Farbe verwaessert. Ein einzelnes Fach
       ist von sich aus bunt genug; staerker zu ziehen hiesse wieder, Farbe zu
       erfinden statt sie aufzugreifen. */
    const mitte = (v[0] + v[1] + v[2]) / 3;
    v = v.map(function (x) {
      const y = mitte + (x - mitte) * EINST.hofSaett;
      return y < 0 ? 0 : y;
    });

    // Deckel gegen Neon -- unveraendert sinnvoll, greift jetzt aber selten.
    const DECKEL = EINST.hofDeckel;
    let oben = Math.max(v[0], v[1], v[2]), unten = Math.min(v[0], v[1], v[2]);
    if (oben > 0 && oben > unten && (oben - unten) / oben > DECKEL) {
      const rest = (oben - oben * (1 - DECKEL)) / (oben - unten);
      v = v.map(function (x) { return oben - (oben - x) * rest; });
    }

    /* Die Helligkeit kommt aus dem Fach selbst und wird nur massvoll
       angehoben. Die alte Untergrenze von 168 hat dunkle Motive um mehr als
       das Doppelte aufgehellt -- daher wirkten manche Lichthoefe zu hell. */
    oben = Math.max(v[0], v[1], v[2]);
    /* Insgesamt dunkler: Untergrenze 140 -> 118, Obergrenze 210 -> 178,
       Anhebung 1,45 -> 1,20. Der Hof folgt damit noch enger der Helligkeit,
       die im Bild selbst steht. */
    const ziel = Math.max(EINST.hofMin, Math.min(EINST.hofMax, oben * EINST.hofAnheb));
    if (oben > 0.0001) {
      v = [v[0] * ziel / oben, v[1] * ziel / oben, v[2] * ziel / oben];
    }
    return v.map(function (x) {
      return Math.round(x < 0 ? 0 : (x > 255 ? 255 : x));
    }).join(',');
  }

  /* Steht im oberen Bildteil eine Lichtquelle -- eine Lampe, die Sonne --,
     dann hat sie einen eigenen Ton, den der Gesamtschein nie trifft: sie ist
     zu klein, um ein Farbfach zu gewinnen. Gemessen wird deshalb nicht die
     Flaeche, sondern die Spitze: die hellsten 5 % der oberen Bildhaelfte.
     Ein Ergebnis zaehlt nur, wenn es wirklich leuchtet (Helligkeit ab 190)
     und dabei bunt genug ist (ab 0,22). Das trennt sauber: die Schiffslampe
     bei "The Mountains" kommt auf 0,27, der helle Himmel bei "The South" auf
     0,01 und der Dunst bei "Track of Time" auf 0,16 -- dort bleibt es also
     bei der einen Lage. */
  function lampenFarbe(img) {
    const N = 32;
    const c = document.createElement('canvas');
    c.width = c.height = N;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    let d;
    try {
      ctx.drawImage(img, 0, 0, N, N);
      d = ctx.getImageData(0, 0, N, N / 2).data;    // nur die obere Haelfte
    } catch (e) { return null; }

    const punkte = [];
    for (let i = 0; i < d.length; i += 4) {
      punkte.push([d[i], d[i + 1], d[i + 2], d[i] + d[i + 1] + d[i + 2]]);
    }
    punkte.sort(function (a, b) { return b[3] - a[3]; });
    const n = Math.max(1, Math.round(punkte.length * 0.05));
    let v = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      v[0] += punkte[i][0]; v[1] += punkte[i][1]; v[2] += punkte[i][2];
    }
    v = v.map(function (x) { return x / n; });

    const hoch = Math.max(v[0], v[1], v[2]), tief = Math.min(v[0], v[1], v[2]);
    if (!hoch) return null;
    if ((v[0] + v[1] + v[2]) / 3 < 190) return null;    // leuchtet nicht
    if ((hoch - tief) / hoch < 0.22) return null;       // zu unbunt

    /* Auf ein ruhiges Mass herunterziehen. Die gemessenen Werte liegen bei
       ueber 230 -- als Schein waere das der hellste Fleck der Seite. */
    return v.map(function (x) {
      return Math.round(Math.min(255, Math.max(0, x * EINST.lampeHell / hoch)));
    }).join(',');
  }

  function buildAura(host) {
    if (!host || host.dataset.aura) return;
    const src = host.querySelector('img:not(.aura)');
    if (!src) return;

    function anlegen(quelle) {
      if (host.dataset.aura) return;
      const farbe = glowFarbe(quelle);
      if (!farbe) return;
      host.dataset.aura = '1';
      const aura = document.createElement('div');
      aura.className = 'aura';
      aura.setAttribute('aria-hidden', 'true');
      aura.style.setProperty('--glow', farbe);

      /* Helle Lichthoefe etwas zurueckhalten. Ein Schein, der fast weiss ist,
         hebt den Grund so weit an, dass der zurueckgenommene Fliesstext
         darunter nicht mehr sicher lesbar bleibt -- gemessen 2,6:1 beim
         Gartenbild. Dunkle, gedeckte Motive haben dieses Problem nicht und
         behalten die volle Staerke. */
      const teile = farbe.split(',').map(Number);
      const hell = (teile[0] + teile[1] + teile[2]) / 3;
      const ab = Math.max(0, Math.min(1, (hell - 120) / 110));
      aura.style.setProperty('--hof-deck', (EINST.hofDeck - EINST.hofDeckAb * ab).toFixed(3));
      /* Wohin der Hof gehaengt wird. Normalerweise in den Kasten selbst.
         Traegt ein Vorfahr "data-hof-sammler", dann dorthin: im Karussell
         bekommt jeder Platz ein transform, und ein Element mit transform
         macht einen eigenen Zeichenkontext auf -- der Hof laege damit ueber
         der Sternenebene statt darunter, und die Kopplung von Sternen und
         Helligkeit waere genau dort ausser Kraft, wo der hellste Schein der
         Seite steht. Daneben gehaengt bleibt er in der unteren Ebene. */
      // Ohne Karussell (reduzierte Bewegung: Liste) traegt jedes Bild seinen
      // Hof selbst -- gesammelt lagen alle Hoefe ueber der ganzen Liste und
      // faerbten sie als graugruener Nebel ein.
      const sammler = reducedMotion ? null : host.closest('[data-hof-sammler]');
      const ziel = sammler || host;
      ziel.insertBefore(aura, ziel.firstChild);
      aura.dataset.grund = aura.style.getPropertyValue('--hof-deck') || String(EINST.hofDeck);
      host._hoefe = [aura];

      const lampe = lampenFarbe(quelle);
      let lampenLage = null;
      if (lampe) {
        lampenLage = document.createElement('div');
        lampenLage.className = 'aura aura-lampe';
        lampenLage.setAttribute('aria-hidden', 'true');
        lampenLage.style.setProperty('--lampe', lampe);
        lampenLage.dataset.grund = String(EINST.lampeDeck);
        lampenLage.style.setProperty('--lampe-deck', String(EINST.lampeDeck));
        ziel.insertBefore(lampenLage, ziel.firstChild);
        host._hoefe.push(lampenLage);
      }

      requestAnimationFrame(function () {
        aura.classList.add('on');
        if (lampenLage) lampenLage.classList.add('on');
        // Das Karussell setzt die Deckkraft seiner Hoefe selbst -- melden.
        host.dispatchEvent(new Event('hofda', { bubbles: true }));
      });
    }

    /* Farbe aus einer 32x32 kleinen Fassung, die der Browser abseits des
       Hauptthreads entpackt und verkleinert. Vorher wurde das grosse Bild
       (bis 2400 px) direkt in die kleine Leinwand gezeichnet -- das zwang es
       beim Auslesen auf dem Hauptthread zu entpacken: gemessen 660 ms bei
       gedrosselter CPU, Aussetzer bis 350 ms genau dann, wenn die
       Projektschau beim Heranscrollen ihre Bilder nachlud (am iPad
       ruckelten die Titelbilder). Ohne createImageBitmap oder bei einem
       Fehler wie bisher. */
    function klein() {
      if (host._auraLaeuft) return;
      host._auraLaeuft = true;
      // Aus der Datei (kommt aus dem Cache): aus dem Bildelement entpackt
      // Chrome auf dem Hauptthread, aus einem Blob im Hintergrund.
      const url = src.currentSrc || src.src;
      if (!window.createImageBitmap || !window.fetch || !url) { anlegen(src); return; }
      fetch(url).then(function (r) { return r.blob(); }).then(function (b) {
        return createImageBitmap(b, { resizeWidth: 32, resizeHeight: 32, resizeQuality: 'medium' });
      }).then(function (bild) {
        // ohne Groessenangabe verstanden: ein grosses Bild, dann wie bisher
        if (bild.width > 64) { if (bild.close) bild.close(); anlegen(src); return; }
        anlegen(bild);
        if (bild.close) bild.close();
      }, function () { anlegen(src); });
    }
    if (src.complete && src.naturalWidth) klein();
    else src.addEventListener('load', klein, { once: true });
  }
  document.querySelectorAll('.page .aura-host').forEach(function (h) { sicher('Lichthof', function () { buildAura(h); }); });
  // Fuer das Reglerfeld: alle schon gebauten Hoefe mit neuen Werten neu bauen.
  reglerHaken.hoefe = function () {
    document.querySelectorAll('.aura-host').forEach(function (host) {
      if (!host.dataset.aura) return;
      (host._hoefe || []).forEach(function (h) { h.remove(); });
      host._hoefe = null;
      delete host.dataset.aura; host._auraLaeuft = false;
      buildAura(host);
    });
  };


  /* ---------- Dieselbe Stelle bei neuer Fenstergroesse ----------
     Dreht man das iPad oder zieht das Fenster kleiner, wird alles darueber
     anders hoch, der Scrollstand bleibt aber stehen. Chrome gleicht das
     beim Fensterwechsel nicht aus, Safari kennt gar keine Verankerung.
     Gemessen: oben auf "Projekte", 2560 -> 1366 breit, danach stand die
     Seite 1700 px tiefer. Jetzt wird beim Scrollen gemerkt, was auf einem
     Drittel der Hoehe steht, und nach der Aenderung wieder dorthin
     gestellt. Auf Touch nur bei neuer Breite (die Adressleiste aendert
     staendig die Hoehe). Ebenso in einem offenen Projekt, das in seinem
     eigenen Kasten scrollt: dort stand man nach quer -> hoch -> quer
     300 px weiter oben. */
  sicher('Verankerung', function () {
    if (!document.elementFromPoint) return;
    const beruehrung = window.matchMedia('(pointer: coarse)').matches;
    let anker = null, ankerY = 0, b = innerWidth, h = innerHeight, mess = null;
    let pAnker = null, pAnkerY = 0;      // im offenen Projekt
    function kasten() { return document.querySelector('.viewer.is-active .viewer-scroll'); }
    function punkt(innen) {
      let el = document.elementFromPoint(innerWidth / 2, innerHeight / 3);
      while (el && el.parentElement && el.offsetHeight < 40) el = el.parentElement;
      if (!el || el === document.body || el === document.documentElement) return null;
      if (innen && !innen.contains(el)) return null;
      return el;
    }
    // Welcher Punkt des Elements auf der Drittel-Linie steht, als Anteil
    // seiner Hoehe -- wird es schmaler und dafuer hoeher, bleibt derselbe
    // Inhalt dort.
    function anteil(el) {
      const r = el.getBoundingClientRect();
      return r.height > 0 ? (innerHeight / 3 - r.top) / r.height : 0;
    }
    function versatz(el, y) {
      const r = el.getBoundingClientRect();
      return r.top + y * r.height - innerHeight / 3;
    }
    function merken() {
      if (innerWidth !== b || innerHeight !== h) return;     // Layout noch nicht nachgezogen
      // Ist ein Projekt offen, liegt die Seite verdeckt still: ihr Anker bleibt.
      if (document.body.classList.contains('is-viewing')) {
        const k = kasten();
        pAnker = k ? punkt(k) : null;
        if (pAnker) pAnkerY = anteil(pAnker);
        return;
      }
      pAnker = null;
      anker = punkt(null);
      if (anker) ankerY = anteil(anker);
    }
    function spaeterMerken() { clearTimeout(mess); mess = setTimeout(merken, 150); }
    window.addEventListener('scroll', spaeterMerken, { passive: true });
    // Der Kasten eines Projekts meldet sein Scrollen nicht nach oben -- abfangen
    document.addEventListener('scroll', function (e) {
      if (e.target !== document && e.target.classList && e.target.classList.contains('viewer-scroll')) spaeterMerken();
    }, { passive: true, capture: true });
    window.addEventListener('load', spaeterMerken);
    spaeterMerken();
    window.addEventListener('resize', function () {
      const neu = innerWidth !== b || (!beruehrung && innerHeight !== h);
      b = innerWidth; h = innerHeight;
      if (neu && anker && anker.isConnected) {
        const r = anker.getBoundingClientRect();
        const ziel = r.top + window.scrollY + ankerY * r.height - innerHeight / 3;
        window.scrollTo({ top: Math.max(0, Math.round(ziel)), behavior: 'instant' });
      }
      const k = kasten();
      if (neu && k && pAnker && k.contains(pAnker)) k.scrollTop += Math.round(versatz(pAnker, pAnkerY));
      spaeterMerken();
    });
  });

  /* ---------- Reisekarten ----------
     Eine Familie von drei Karten: The Same Gray (Schottland), The Mountains
     und The South (beide Alpen). Alle teilen denselben Motor und dieselben
     Zuege -- gestapelte Hoehenschichten wie Papierlagen mit Tuschkanten,
     die warme Lichtspur der Route, bewegte Wasserlinien wie auf alten
     Seekarten, eine kleine Kompassnadel, die Beschriftung unten, der
     Knopf zum Ueberspringen. Jede hat aber ihre eigene Farbwelt:
     Schottland Nachtblau, The Mountains Tanne und Gletscher, The South
     Dolomitstein und Lagune mit einer Route im Rosa des Alpengluehens.

     Scrollen ist die Reise: die Kamera fliegt von Ort zu Ort und steht an
     jedem Ort still, bis dort die Bilder erscheinen. Am Ende faehrt sie
     ins grosse Bild zurueck, und die Route zerfaellt zu Sand.

     Die Karten sind gezeichnet, nicht geladen: jede ist EINE Datei (0,5
     bis 0,9 MB), gebaut von werkzeug/karte_bau.py aus freien Hoehendaten,
     Strassenrouten und Seen aus OpenStreetMap; die Einstellungen je Karte
     stehen in werkzeug/karten/. Geladen wird erst, wenn die Projektseite
     aufgeht. Gezeichnet wird mit WebGL ohne Bibliothek, auch Route, Punkte,
     und Sand; nur die Ortsnamen stehen auf einer 2D-Ebene
     darueber.

     Orte und Reihenfolge folgen den Aufnahmeorten und -zeiten der Fotos
     (GPS und Zeitstempel in den Dateien). Orte ohne Foto (bei
     Lochcarron) stammen aus der ersten Ortsliste; ihr Tag ist
     geschaetzt. */
  // Ein Bild der Karte: 800 und 1600 px breit, als WebP.
  function kbild(basis, verhaeltnis) {
    return { bild: basis + '-800.webp', srcset: basis + '-800.webp 800w, ' + basis + '-1600.webp 1600w',
             verhaeltnis: verhaeltnis || '4 / 3' };
  }
  // Standbild aus dem Film: im Format des Films (4096 x 1976), ungeschnitten.
  function kfilm(basis) { return kbild(basis, '4096 / 1976'); }
  const KSG = 'Images/web/karte-same-gray/', KMO = 'Images/web/karte-mountains/';
  const KARTEN = {
    schottland: {
      datei: 'daten/schottland-karte.bin.gz',
      // Tage je Ort (0 = 17. Juli, 10 = 27. Juli), aus den Aufnahmezeiten
      // und Luis' Zeitplan. Bei Lochcarron (26.) hat kein Foto: geschaetzt.
      // Skye steht fuer die Tage 20.-22., bevor es zu den Einzelstationen geht.
      tage: { je: [[0, 1], [1, 2], [2, 2], [3, 5], [6, 6], [7, 7], [9, 9]], anzahl: 11, erster: 17, monat: ' Juli 2026' },
      zeitraum: '17.–27. Juli 2026',
      namen: ['Auchindrain', 'Ardnamurchan', 'Sanna Beach', 'Skye', 'The Storr', 'Neist Point', 'bei Lochcarron'],
      /* Sammelstation: die Kamera zeigt das Gebiet von oben mit allen seinen
         Stationen, dann geht es zu ihnen einzeln. Der Punkt der Sammelstation
         selbst (Sligachan, mitten auf Skye) liegt nur auf der Route, damit sie
         dort entlangfaehrt; gezeichnet wird er nicht. */
      gruppen: { 3: [3, 4, 5] },
      zeile: 4.3,                            // Bilder je Zeile der Tafel (siehe tafelSetzen)
      /* Bilder je Station (Index wie bei namen): erst die Handyfotos in der
         Reihenfolge der Aufnahme, dann die Standbilder aus dem Film. Ohne
         Eintrag bleibt "Bild folgt". */
      medien: {
        0: [kbild(KSG + 'img-7140'), kbild(KSG + 'img-7146'), kbild(KSG + 'img-7151'),
            kfilm(KSG + 'film-auchindrain-1'), kfilm(KSG + 'film-auchindrain-2')],
        1: [kfilm(KSG + 'film-ardnamurchan-1'), kfilm(KSG + 'film-ardnamurchan-2'), kfilm(KSG + 'film-ardnamurchan-3')],
        2: [kbild(KSG + 'img-7206'), kbild(KSG + 'img-7216'), kbild(KSG + 'img-7219'), kbild(KSG + 'img-7227'),
            kfilm(KSG + 'film-sanna-beach')],
        3: [kfilm(KSG + 'film-skye'), kbild(KSG + 'mam-udal')],
        4: [kbild(KSG + 'img-7291'), kfilm(KSG + 'film-storr'), kfilm(KSG + 'film-storr-2')],
        5: [kbild(KSG + 'img-7319'),
            { video: 'video/web/karte-same-gray/neist-point-720.mp4', poster: 'video/web/karte-same-gray/neist-point-poster.jpg', hoch: true, ton: true },
            kfilm(KSG + 'film-neist-point-1'), kfilm(KSG + 'film-neist-point-2'), kfilm(KSG + 'film-neist-point-3')],
        6: [kfilm(KSG + 'film-strathcarron')]
      },
      // Text je Station, steht ueber den Bildern. Wortgleich von Luis.
      texte: {
        0: 'Erste Station. Stephen Corrall getroffen, am 17. bis spät in die Nacht das Township vorbereitet. Dreh am 18. von 7 bis 13 Uhr, die Innenaufnahmen. Das Tageslicht reichte nicht, also haben wir uns die Morgensonne mit einem Lichtsetup selbst gebaut.',
        1: 'Weiterfahrt am Nachmittag des 18. Gedreht in den Bergen der Halbinsel und in der Blauen Stunde an der Küste.',
        2: 'Schwarz-Weiß-Aufnahmen von Stephen als Gestrandetem, in den Hügeln und vor allem am Strand, bei Sonne. Dazu Farbaufnahmen aus der Gegenwart, ebenfalls am Strand: Stephen als Fischer und Stephen, der aufs Meer schaut. Dort war das Wetter schlechter.',
        3: 'Ab dem 20. auf Skye. Mit Drohne und Teleobjektiv: Tiere, Nebel, Meer. Es hat jeden Tag geregnet, dazu kamen schwere Stürme, und genau das hat uns die besten Motive gebracht.',
        4: 'Nebel und starker Wind am Old Man of Storr, und deshalb hier besonders gute Drohnenaufnahmen. Die Berge im Nebel sind ganz am Anfang des Films zu sehen. In der Nähe haben wir mit dem 600-mm-Teleobjektiv Highland Cattle gefilmt.',
        5: 'Mehrere Tage hier, mit Übernachtung vor Ort. Besonders schwere Stürme. Wir haben versucht, mitten im Sturm mit der Drohne zu filmen, aber es ging nicht. Stattdessen haben wir mit dem 14-mm-Weitwinkel auf der Kamera gedreht, und daraus ist die Eröffnungsszene des Films geworden. Viele Wildvögel, vor allem Kormorane. Wale haben wir vergeblich zu sichten versucht.',
        6: 'Hier wollten wir eigentlich zu einem Cottage fahren und dort drehen, aber der Weg war unbefahrbar. Also haben wir improvisiert: die Aufnahmen von Stephen am Fluss und die Szene, in der er Wasser schöpft, auf Wiesen im Nebel, bei strömendem Regen. Dazu extrem viele Midges, die berüchtigten schottischen Stechmücken.'
      },
      /* Seenebel: um die Reise herum bleibt es klar ("klar": West, Sued,
         Ost, Nord in Grad), nach aussen zieht Nebel auf -- die Aeusseren
         Hebriden liegen schon leicht darin, der Osten verschwindet langsam.
         "weich": auf wie vielen km er dicht wird. Drei duenne Lagen in
         verschiedener Hoehe (m) mit ihrer Dichte: ueber dem Meer und in den
         Taelern liegen alle drei uebereinander, hohe Berge ragen heraus. */
      /* "schnitt": eine schraege Kante, die die Nordwest-Ecke des klaren
         Gebiets abschneidet (von Punkt zu Punkt, Laenge/Breite) -- dort
         rueckt der Nebel naeher an Neist Point und The Storr heran. */
      /* "rund": Radius (km), mit dem die Ecken des klaren Gebiets gerundet
         sind -- der Nebel kommt dann von allen Seiten wie um eine Lichtung,
         nicht als Vorhang von links und rechts. Von Norden rueckt er bis
         nah an Skye heran. Die Farbe: ein graues Blau, heller als die
         Berge, damit der Nebel als eigene Schicht ueber ihnen liegt. Fast
         neutral: mit [0.3, 0.33, 0.37] wirkte er petrol, gruen-blau. */
      /* "unten", "oben": Baender am Bildrand, [Breite ohne Nebel, Breite
         ganz] -- unten flach herein, oben Schwaden; beide mittel dicht. */
      /* "schwelle": wie hoch das Nebelfeld sein muss, damit dort Nebel liegt
         -- im klaren Gebiet (vereinzelte Baenke) und draussen (fast
         geschlossen). "lagen": Hoehe (m), Deckkraft, Schwelle +/-: die
         unterste Lage deckt am meisten, die hoechste am wenigsten, so
         ragen Berge heraus. "wind": km/s. */
      nebel: { klar: [-7.9, 55.95, -4.65, 57.63], schnitt: [[-6.95, 57.58], [-6.3, 57.83]],
               rund: 35, nord: 4, weich: 110, farbe: [0.325, 0.332, 0.35],
               unten: [56.02, 55.72], oben: [57.58, 57.86], hoch: 0.07, schwelle: [0.7, 0.51], wind: 0.6,
               lagen: [[40, 0.92, -0.02], [170, 0.8, 0.01], [420, 0.65, 0.04]], dunst: 0.55,
               /* Aus der Naehe keine Nebelbank mehr, nur Luftperspektive: die
                  Ferne wird heller und kuehler, tief ueber dem Boden mehr als auf
                  den Bergen. staerke: hoechstens (an den Orten), ab/weite: ab
                  welchem Abstand und wie schnell er zunimmt (je Kameraabstand),
                  hoehe (m): in dieser Hoehe noch gut ein Drittel. */
               nahDunst: { staerke: 0.4, ab: 0.85, weite: 1.2, hoehe: 500, farbe: [0.2, 0.22, 0.27] } },
      meerFlach: true,
      /* Gelaende: keine gestapelten Hoehenplatten mehr, sondern eine
         durchgehende Landschaft -- ein Netz, dessen Hoehe an jedem Punkt aus
         dem Hoehenmodell kommt, darauf eine Schattierung aus feinen Hoehen-
         daten (rund 40 m im Gebiet der Reise, Licht von Nordwesten, Taeler
         dunkler). Gebaut von werkzeug/gelaende_bau.py: je Bereich ein
         Formbild (Hoehe, Abstand zur Kueste) und ein Schattenbild. "rand":
         Weltkoordinaten (km) links, oben, rechts, unten; "netz": Felder je
         Seite. "licht": Tiefe der Schatten, Staerke des Lichts, Glanz der Grate,
         Kontrast der Schatten aus der Naehe. */
      gelaende: { basis: 'daten/schottland', hmax: 1350, sdfKm: 1.5, licht: [0.4, 0.25, 0.05, 1.4],
                  /* Hoehenlinien auf dem Land (Stil der Linien im Meer): auf
                     Luis' Wunsch aus. Wieder an mit
                     hoehenlinien: { farbe: [0.78, 0.77, 0.74], staerke: 0.14, dichte: 7, licht: 0.8 }
                     -- das genaue Hoehenbild dazu baut gelaende_bau.py, wenn
                     "hoehe": [2048, 4096] unter "innen" in schottland.json steht. */
                  /* "hebriden": Lewis und Harris fein -- von The Storr aus sieht man
                     nach Nordwesten dorthin, aus den groben Daten wirkte es flach. */
                  bereiche: [{ name: 'innen', rand: [-151.637, 82.38, 63.738, -128.204], netz: 1024, hoehe: true, gross: true, kueste: true },
                             { name: 'hebriden', rand: [-103.105, 175.507, -33.327, 78.964], netz: 384, gross: true, kueste: true }],
                  aussen: { rand: [-221.457, 197.711, 221.457, -197.878], netz: 384 } },
      ueberhoehung: 1.8,
      grund: [0.016, 0.03, 0.05],
      /* Land: Taeler tief blau, nach oben heller und grauer -- Berge setzen
         sich ab, statt im selben Blau zu verschwimmen. "ruhe": wie stark
         die Stufen aus der Ferne zusammenruecken (sonst 0,55), "meerTief":
         das tiefe Meer nur halb so dunkel wie sonst, ohne schwarze Becken. */
      land: [[0.085, 0.11, 0.15], [0.135, 0.165, 0.21], [0.24, 0.265, 0.3], [0.52, 0.54, 0.565]],
      landKurve: 0.65, ruhe: 0.2, meerTief: 0,
      wasser: [0.014, 0.025, 0.04],
      linien: { meer: [0.56, 0.6, 0.62, 0.07], ufer: [0.88, 0.84, 0.74, 0.55], land: [0.74, 0.73, 0.67, 0.08] },
      tinte: '226, 216, 190', tinteGl: [0.84, 0.82, 0.74],
      route: { hell: '255, 222, 178', schein: '255, 170, 90', leise: '240, 200, 150', sand: '250, 214, 168',
               ort: '255, 196, 130', ring: '255, 226, 190', punkt: '255, 236, 212' },
      nah: [56, 68],                         // Kameraabstand an den Orten (quer / hochkant), km
      ueberflug: 40,                         // ab so vielen km Strecke steigt der Flug bis zur ganzen Uebersicht
      wellen: [0.7, 3.2, 2.6, 8.0]          // Abstand fein/grob (km), Abklingen fein/grob (km)
    },
    /* The Mountains: dunkle Tannentaeler, Schiefer an den Haengen, oben
       Firn und Gletscher fast weiss; Bergseen in tiefem Gletschergruen,
       Linien in kuehlem Silber. Die Route bleibt warm -- Sonne auf Schnee. */
    mountains: {
      datei: 'daten/mountains-karte.bin.gz',
      zeitraum: '5.–30. August 2025',
      // Reihenfolge nach den Aufnahmezeiten (5.-15. August, Sylt am 29./30.).
      namen: ['Königssee', 'Reit im Winkl', 'Hintersee', 'Ramsau', 'St. Johann in Ranui', 'Pragser Wildsee',
              'Alta Badia', 'Seiser Alm', 'Karersee', 'Seceda', 'Wengen', 'Sylt'],
      medien: {
        0: [kbild(KMO + 'img-4485'), kbild(KMO + 'img-4495'), kbild(KMO + 'img-4496')],
        1: [kbild(KMO + 'img-4521')],
        2: [kbild(KMO + 'img-4533')],
        3: [kbild(KMO + 'img-4546')],
        4: [kbild(KMO + 'img-4559'), kbild(KMO + 'img-4561')],
        5: [kbild(KMO + 'img-4576'), kbild(KMO + 'img-4588')],
        6: [kbild(KMO + 'img-4602'), kbild(KMO + 'img-4605')],
        7: [kbild(KMO + 'img-4616')],
        8: [kbild(KMO + 'img-4631', '16 / 9'), kbild(KMO + 'img-4632')],
        9: [kbild(KMO + 'img-4670'), kbild(KMO + 'img-4672'), kbild(KMO + 'img-4676')],
        // Die Musikkapelle: Ton erst auf Knopfdruck, dann fuer genau einen Durchlauf.
        10: [kbild(KMO + 'img-4688'), kbild(KMO + 'img-4690'),
             { video: 'video/web/karte-mountains/musikkapelle.mp4', poster: 'video/web/karte-mountains/musikkapelle-poster.jpg',
               verhaeltnis: '16 / 9', ton: 'einmal' }],
        11: [kbild(KMO + 'img-4737'), kbild(KMO + 'img-4750')]
      },
      /* Gelaende wie bei Schottland, aber drei Bereiche: die Alpen von den
         Dolomiten bis Berchtesgaden (fein, mit allen Bergseen), Sylt, und die
         ganze Karte grob. Seen malt der Gelaende-Shader selbst. Gebaut von
         werkzeug/gelaende_bau.py aus werkzeug/karten/mountains.json. */
      /* "sand": Farbe, Staerke, Hoehe (m), ab der er ausklingt, und wo er weg ist --
         nur in Bereichen mit "sand" (Sylt; im Tiefland der Uebersicht wurde er fleckig). */
      gelaende: { basis: 'daten/mountains', hmax: 4600, sdfKm: 1.5, licht: [0.4, 0.25, 0.05, 1.4], abstand: false,
                  sand: [0.36, 0.37, 0.32, 0.9, 25, 70],
                  bereiche: [{ name: 'alpen', rand: [21.263, -326.442, 204.875, -492.282], netz: 1024, gross: true, kueste: true },
                             { name: 'sylt', rand: [-197.65, 495.409, -148.213, 446.312], netz: 256, gross: true, kueste: true, sand: true }],
                  aussen: { rand: [-240.225, 522.734, 240.031, -522.734], netz: 384, gross: true, kueste: true } },
      ueberhoehung: 1.35,
      grund: [0.018, 0.035, 0.038],
      land: [[0.05, 0.085, 0.075], [0.08, 0.125, 0.115], [0.15, 0.2, 0.2], [0.34, 0.4, 0.42], [0.86, 0.9, 0.92]],
      wasser: [0.02, 0.075, 0.085],
      linien: { meer: [0.6, 0.7, 0.72, 0.07], ufer: [0.82, 0.92, 0.94, 0.55], land: [0.7, 0.8, 0.8, 0.11] },
      tinte: '214, 230, 232', tinteGl: [0.82, 0.92, 0.94],
      route: { hell: '255, 216, 156', schein: '255, 168, 80', leise: '240, 204, 150', sand: '250, 216, 166',
               ort: '255, 196, 120', ring: '255, 226, 186', punkt: '255, 238, 210' },
      // Sandkoerner am Ende: die Karte ist gut 2,5-mal so gross wie Schottland,
      // mit dessen Abstand (0,5 km) lag die Spur als dichter Schlauch da.
      sandSchritt: 0.8,
      wellen: [0.22, 0.9, 0.8, 2.5]
    },
    /* The South: warmer Stein -- Umbra in den Taelern, Terrakotta an den
       Haengen, oben der helle Kalk der Dolomiten; Adria und Lagune tief-
       blau, Linien in Sepia. Die Route leuchtet im Rosa des Alpen-
       gluehens, wie die Dolomiten am Abend. */
    south: {
      datei: 'daten/south-karte.bin.gz',
      namen: ['Innsbruck', 'Dolomiten', 'Venedig'],
      ueberhoehung: 1.35,
      grund: [0.04, 0.03, 0.028],
      // Die Ebene (Padua, Treviso, 0-60 m) warm und heller -- vorher war sie
      // so dunkel wie die Adria und sah aus wie Meer.
      land: [[0.21, 0.15, 0.105], [0.25, 0.175, 0.12], [0.32, 0.23, 0.16], [0.5, 0.41, 0.33], [0.9, 0.84, 0.74]],
      wasser: [0.035, 0.055, 0.075],
      linien: { meer: [0.62, 0.58, 0.52, 0.08], ufer: [0.94, 0.86, 0.72, 0.55], land: [0.82, 0.72, 0.6, 0.12] },
      tinte: '236, 212, 176', tinteGl: [0.92, 0.84, 0.72],
      route: { hell: '255, 208, 198', schein: '240, 118, 118', leise: '240, 182, 172', sand: '250, 200, 190',
               ort: '255, 168, 158', ring: '255, 216, 208', punkt: '255, 234, 228' },
      wellen: [0.5, 2.4, 2.0, 6.0]
    },
    /* Track of Time: mit der Bäderbahn Molli von Kühlungsborn West nach
       Bad Doberan, 15,4 km auf 900-mm-Gleisen, an der Ostseeküste entlang.
       Farbwelt Kohle und Glut: kohleschwarze Senken, glimmendes Braun,
       oben Asche; die Ostsee kaltes Stahlgrau, Linien in Messing. Die
       Route ist hier ein Gleis mit allen Halten, die gefahrene Strecke
       glueht, und vorne steigt Dampf auf.
       Alles ist rund zwanzigmal kleiner als bei den anderen Karten --
       daher der naehere Kamerastand, das feinere Gradnetz (0,05 Grad) und
       die engeren Wasserlinien. Die Huegel der Kuehlung sind nur 130 m
       hoch und deshalb stark ueberhoeht. */
    track: {
      datei: 'daten/track-karte.bin.gz',
      namen: ['Kühlungsborn', 'Bad Doberan'],
      bahn: true,
      /* Die Kuehlung ist ein Huegelzug bis 130 m, keine Berge: nur maessig
         ueberhoeht, und oben kein helles "Gipfel"-Weiss. */
      ueberhoehung: 3.5,
      nah: [6.5, 8.5],                       // Kameraabstand an den Orten (quer / hochkant), km
      halbMin: 7,
      // Land heller und warm, das Wasser deutlich anders: kuehles Stahlblau.
      grund: [0.05, 0.065, 0.08],
      land: [[0.2, 0.14, 0.09], [0.25, 0.175, 0.11], [0.31, 0.215, 0.135], [0.37, 0.26, 0.165], [0.43, 0.305, 0.195]],
      wasser: [0.09, 0.13, 0.165],
      linien: { meer: [0.62, 0.72, 0.8, 0.12], ufer: [0.96, 0.8, 0.56, 0.75], land: [0.9, 0.7, 0.46, 0.16] },
      tinte: '224, 184, 130', tinteGl: [0.88, 0.72, 0.5],
      route: { hell: '255, 196, 130', schein: '255, 110, 30', leise: '230, 170, 110', sand: '240, 190, 140',
               ort: '255, 150, 70', ring: '255, 210, 160', punkt: '255, 230, 200' },
      sandSchritt: 0.012,
      wellen: [0.12, 0.5, 0.45, 1.4]
    }
  };

  document.querySelectorAll('.karte[data-karte]:not([hidden])').forEach(function (el) {
    const cfg = KARTEN[el.dataset.karte];
    // Faellt eine Karte aus, bleibt der Rest der Seite bedienbar.
    if (cfg) sicher('Karte ' + el.dataset.karte, function () { reisekarte(el, cfg); });
  });

  function reisekarte(wurzel, CFG) {
    if (CFG.nebel) wurzel.classList.add('mit-nebel');
    const viewer = wurzel.closest('.viewer');
    const scroller = wurzel.closest('.viewer-scroll');
    if (!viewer || !scroller) return;
    const lauf = wurzel.querySelector('.karte-lauf');
    const halt = wurzel.querySelector('.karte-halt');
    const glc = wurzel.querySelector('.karte-gl');
    const linc = wurzel.querySelector('.karte-linien');
    const datum = wurzel.querySelector('.karte-datum');
    const zeit = wurzel.querySelector('.karte-zeit');
    wurzel.tabIndex = -1;
    let tafelSicht = 0, tafelLinks = 0, tafelUnten = 0, freiUnten = 0;
    const knopfZurueck = document.createElement('button'), knopfVor = document.createElement('button');
    knopfZurueck.type = knopfVor.type = 'button';
    knopfZurueck.className = 'karte-schritt zurueck'; knopfVor.className = 'karte-schritt vor';
    knopfZurueck.textContent = '‹'; knopfVor.textContent = '›';
    knopfZurueck.setAttribute('aria-label', 'Vorige Station'); knopfVor.setAttribute('aria-label', 'Nächste Station');
    zeit.after(knopfZurueck, knopfVor);
    const bilder = Array.from(wurzel.querySelectorAll('.karte-bild'));

    /* Beschriftung: bei Schottland das Datum (Tag fuer Tag), bei den
       Alpenkarten der Ort -- deren Tage kommen noch. */
    const TAGE = CFG.tage;
    const ANZAHL = TAGE ? TAGE.anzahl : CFG.namen.length;
    const UEBERHOEHUNG = CFG.ueberhoehung;
    const FOV = 34 * Math.PI / 180;

    for (let i = 0; i < ANZAHL; i++) zeit.appendChild(document.createElement('i'));
    const striche = Array.from(zeit.children);

    /* ---- Beschriftung: weich ueberblendet ---- */
    const lagen = Array.from(datum.children);
    let tagJetzt = null, lageJetzt = 0;
    function zeigeTag(tag) {
      if (tag === tagJetzt) return;
      tagJetzt = tag;
      lageJetzt = 1 - lageJetzt;
      lagen[lageJetzt].textContent = TAGE ? (TAGE.erster + tag) + '.' + TAGE.monat
                                          : (tag < 0 ? (CFG.zeitraum || CFG.namen.join(' · ')) : CFG.namen[tag]);
      lagen[lageJetzt].classList.add('ist-an');
      lagen[1 - lageJetzt].classList.remove('ist-an');
      striche.forEach(function (s, k) { s.classList.toggle('ist-an', k === tag); });
    }

    function glatt(x) { x = Math.max(0, Math.min(1, x)); return x * x * x * (x * (x * 6 - 15) + 10); }
    function stufe(a, b, x) { const u = Math.max(0, Math.min(1, (x - a) / (b - a))); return u * u * (3 - 2 * u); }
    // wie stufe, aber auch die Beschleunigung setzt weich ein und aus (kein Ruck)
    function stufe5(a, b, x) { const u = b > a ? Math.max(0, Math.min(1, (x - a) / (b - a))) : 1; return u * u * u * (u * (6 * u - 15) + 10); }
    function mix(a, b, f) { return a + (b - a) * f; }
    function logMix(a, b, f) { return Math.exp(mix(Math.log(a), Math.log(b), f)); }
    function winkelMix(a, b, f) { const d = ((b - a + 540) % 360) - 180; return a + d * f; }
    function kurs(dx, dy) { return Math.atan2(dx, dy) * 180 / Math.PI; }

    /* ---- Matrizen (Spalten zuerst, wie WebGL sie will) ---- */
    function perspektive(fy, as, n, f) {
      const t = 1 / Math.tan(fy / 2), r = 1 / (n - f);
      return [t / as, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) * r, -1, 0, 0, 2 * f * n * r, 0];
    }
    function blickAuf(e, c, u) {
      let zx = e[0] - c[0], zy = e[1] - c[1], zz = e[2] - c[2];
      let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
      let xx = u[1] * zz - u[2] * zy, xy = u[2] * zx - u[0] * zz, xz = u[0] * zy - u[1] * zx;
      l = Math.hypot(xx, xy, xz); xx /= l; xy /= l; xz /= l;
      const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
      return [xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
              -(xx * e[0] + xy * e[1] + xz * e[2]), -(yx * e[0] + yy * e[1] + yz * e[2]),
              -(zx * e[0] + zy * e[1] + zz * e[2]), 1];
    }
    function mal(a, b) {
      const o = new Array(16);
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
        o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      }
      return o;
    }

    let D = null;                       // Daten nach dem Laden
    let GEL = null;                     // Gelaende (Bilder und Hoehen), wenn die Karte eins hat
    let phasen = [], EINHEITEN = 12;
    let fluege = [], kurse = [], wege = [], wegAb = [], GESAMT = 0, orte = [], blick = [], mitte = [0, 0], halb = [100, 100];
    // Kamera je Station: nah und schraeg, bei einer Sammelstation von oben.
    let kams = [];
    const GRUPPEN = CFG.gruppen || {};
    function glieder(i) { return GRUPPEN[i] || null; }
    // Zu welcher Sammelstation ein Ort gehoert (sie selbst eingeschlossen), sonst -1.
    function gruppeVon(i) {
      for (const g in GRUPPEN) if (GRUPPEN[g].indexOf(i) >= 0) return +g;
      return -1;
    }
    // Wie weit das Licht ins Gebiet reicht: drei Viertel bis zum fernsten Ort.
    function gruppenRadius(g) {
      let r = 1;
      GRUPPEN[g].forEach(function (i) { r = Math.max(r, Math.hypot(orte[i][0] - orte[g][0], orte[i][1] - orte[g][1])); });
      return r * 0.75;
    }
    let uebersicht = null, gross = null;
    const NAH = { dist: 24, pitch: 56 };

    /* ---- Wege vorbereiten: Laengen, Punkt und Richtung an Stelle L ---- */
    // Strassenverlauf leicht runden (Chaikin), Anfang und Ende bleiben.
    function rund(p) {
      for (let n = 0; n < 2; n++) {
        const q = [p[0]];
        for (let i = 0; i < p.length - 1; i++) {
          const a = p[i], b = p[i + 1];
          q.push([0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1], 0.75 * a[2] + 0.25 * b[2]]);
          q.push([0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1], 0.25 * a[2] + 0.75 * b[2]]);
        }
        q.push(p[p.length - 1]);
        p = q;
      }
      return p;
    }
    function wegAus(pkte) {
      pkte = rund(pkte);
      const L = [0];
      for (let i = 1; i < pkte.length; i++) {
        L.push(L[i - 1] + Math.hypot(pkte[i][0] - pkte[i - 1][0], pkte[i][1] - pkte[i - 1][1]));
      }
      return { p: pkte, L: L, len: L[L.length - 1] };
    }
    function punkt(w, l) {
      l = Math.max(0, Math.min(w.len, l));
      let lo = 0, hi = w.L.length - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (w.L[m] < l) lo = m; else hi = m; }
      const f = (l - w.L[lo]) / ((w.L[hi] - w.L[lo]) || 1);
      const a = w.p[lo], b = w.p[hi];
      return [mix(a[0], b[0], f), mix(a[1], b[1], f), mix(a[2], b[2], f)];
    }
    // Richtung als Sehne ueber ein Stueck Weg: eine kurvige Strasse soll
    // die Kamera nicht hin- und herreissen.
    function richtung(w, l) {
      const a = Math.max(4, Math.min(28, w.len * 0.2));
      const p = punkt(w, l - a), q = punkt(w, l + a);
      return kurs(q[0] - p[0], q[1] - p[1]);
    }

    /* Flugbahn nach van Wijk & Nuij, "Smooth and efficient zooming and
       panning" (2003). w ist die sichtbare Breite, u der Weg am Boden. */
    const RHO = 1.6;
    const BREITE = 2 * Math.tan(FOV / 2);             // sichtbare Hoehe je km Abstand
    function flugBauen(A, B, w0, w1) {
      const u1 = Math.hypot(B[0] - A[0], B[1] - A[1]), r2 = RHO * RHO;
      if (u1 < 0.01) {
        const S = Math.abs(Math.log(w1 / w0)) / RHO || 0.001;
        return { S: S, u1: 0, wMax: Math.max(w0, w1), u: function () { return 0; },
                 w: function (s) { return w0 * Math.exp(Math.log(w1 / w0) * s / S); } };
      }
      const b0 = (w1 * w1 - w0 * w0 + r2 * r2 * u1 * u1) / (2 * w0 * r2 * u1);
      const b1 = (w1 * w1 - w0 * w0 - r2 * r2 * u1 * u1) / (2 * w1 * r2 * u1);
      const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0), r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
      const fl = {
        S: (r1 - r0) / RHO, u1: u1,
        w: function (s) { return w0 * Math.cosh(r0) / Math.cosh(RHO * s + r0); },
        u: function (s) { return w0 / r2 * (Math.cosh(r0) * Math.tanh(RHO * s + r0) - Math.sinh(r0)); }
      };
      fl.wMax = 0;
      for (let j = 0; j <= 40; j++) fl.wMax = Math.max(fl.wMax, fl.w(fl.S * j / 40));
      return fl;
    }

    // qx, qy: welcher Anteil der Bildbreite bzw. -hoehe zur Verfuegung steht.
    function einpassen(punkte, pitch, bearing, extra, W, H, qx, qy) {
      // Ausdehnung in Bildrichtung: "rechts" und "oben" haengen vom Kurs ab.
      const b = bearing * Math.PI / 180;
      const vx = Math.sin(b), vy = Math.cos(b), rx = Math.cos(b), ry = -Math.sin(b);
      let u0 = 1e9, u1 = -1e9, w0 = 1e9, w1 = -1e9;
      punkte.forEach(function (p) {
        const u = p[0] * rx + p[1] * ry, w = p[0] * vx + p[1] * vy;
        u0 = Math.min(u0, u); u1 = Math.max(u1, u); w0 = Math.min(w0, w); w1 = Math.max(w1, w);
      });
      const t = Math.tan(FOV / 2), as = W / H;
      const eu = (u1 - u0) / 2, ew = (w1 - w0) / 2;
      // Unten Platz fuer das Datum: die Mitte etwas nach "unten" im Bild.
      const dist = Math.max(ew / (t * (qy || 1)), eu / (t * as * (qx || 1))) * extra;
      const uc = (u0 + u1) / 2, wc = (w0 + w1) / 2 - ew * 0.14;
      return { x: uc * rx + wc * vx, y: uc * ry + wc * vy, z: 0, dist: dist, pitch: pitch, bearing: bearing };
    }

    /* Der Teil des Bildes, den die Bildtafel frei laesst: am breiten Schirm
       links neben ihr, im Hochformat unter ihr. */
    // In der Draufsicht einer Sammelstation leuchten ihre Stationen mit.
    function imGebiet(k, i) { return !!k.gruppe && k.gruppe.indexOf(i) >= 0; }
    function ortHell(k, i) {
      return Math.max(i === k.ort ? k.sicht : 0, imGebiet(k, i) ? 0.7 * k.sicht : 0, k.alleHell * 0.55);
    }
    // Rechts bleibt Platz fuer die Ortsnamen, die neben den Punkten stehen.
    // Freie Flaeche neben (quer) bzw. unter (hochkant) der Tafel m.
    function frei(W, H, m) {
      if (!m) m = { links: tafelLinks, unten: tafelUnten, frei: freiUnten };
      if (m.links > 0) return [Math.max(0.3 * W, m.links - 0.12 * W), H];
      if (m.unten > 0) return [W, Math.max(0.25 * H, m.frei - m.unten)];
      return [W, H];
    }
    /* Masse der Tafel je Station, gemessen, sobald ihre Bilder gesetzt
       sind. Die Kamera richtet sich danach schon im Anflug -- vorher rueckte
       sie erst beim Einblenden der Tafel zur Seite, und beim Abflug wieder
       zurueck: ein Schwenk in eine andere Richtung als die Fahrt. */
    let masse = {};
    let sperren = null;          // Knoepfe ueber der Karte (siehe linien)
    function mass(i) {
      if (i < 0 || !(CFG.medien && CFG.medien[i] && CFG.medien[i].length)) return { links: 0, unten: 0, frei: 0 };
      return masse[i] || vermessen(i) || { links: tafelLinks, unten: tafelUnten, frei: freiUnten };
    }
    /* Sammelstation: von oben, Norden oben, mit allen Stationen des Gebiets
       im Bild. Steht die Bildtafel (s = ihre Sichtbarkeit), passt die
       Kamera das Gebiet in den freien Teil daneben bzw. darunter ein; den
       Versatz dorthin macht kamera(). */
    const DRAUF = 16;
    function gruppenKam(i, W, H, s) {
      const pkte = glieder(i).map(function (j) { return orte[j]; });
      const c0 = einpassen(pkte, DRAUF, 0, 1.4, W, H);
      if (!s) return c0;
      const f = frei(W, H, mass(i));
      const c1 = einpassen(pkte, DRAUF, 0, 1.3, W, H, f[0] / W, f[1] / H);
      return { x: mix(c0.x, c1.x, s), y: mix(c0.y, c1.y, s), z: 0,
               dist: logMix(c0.dist, c1.dist, s), pitch: DRAUF, bearing: 0 };
    }

    // Wo die Kamera an einem Ort steht (eine Sammelstation: mit Tafel daneben).
    function kamFuer(i) { return glieder(i) ? gruppenKam(i, W, H, 1) : kams[i]; }

    function vorbereiten(W, H) {
      // Im Hochformat sieht eine steile Schraegsicht vor allem Horizont;
      // dort blickt die Kamera etwas mehr nach unten und steht hoeher.
      const hoch = H / W > 1.2;
      NAH.pitch = hoch ? 49 : 63;
      const nah = CFG.nah || [24, 30];
      NAH.dist = hoch ? nah[1] : nah[0];
      /* Mit Gelaende liegen Orte und Route auf seiner Hoehe; die Route wird
         dazu fein unterteilt, damit sie ueber Kuppen und durch Taeler
         laeuft statt geradeaus hindurch. */
      function boden(p) { return GEL ? Math.max(0, gelaendeHoehe(p[0], p[1])) / 1000 * UEBERHOEHUNG : p[2] * UEBERHOEHUNG; }
      function dichter(w) {
        if (!GEL) return w;
        const r = [w[0]];
        for (let i = 1; i < w.length; i++) {
          const a = w[i - 1], b = w[i], m = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.25);
          for (let j = 1; j <= m; j++) r.push([mix(a[0], b[0], j / m), mix(a[1], b[1], j / m), 0]);
        }
        return r;
      }
      orte = D.orte.map(function (o) { return [o[0], o[1], boden(o)]; });
      wege = D.wege.map(function (w) {
        return wegAus(dichter(w).map(function (p) { return [p[0], p[1], boden(p)]; }));
      });
      wegAb = []; GESAMT = 0; halte = null;
      wege.forEach(function (w) { wegAb.push(GESAMT); GESAMT += w.len; });

      // Blickrichtung je Ort: in Fahrtrichtung der Ankunft, fuer den ersten
      // in Richtung der Abfahrt. Waehrend des Aufenthalts schwenkt die
      // Kamera um 6 Grad weiter -- ein langsamer Schwenk statt Standbild.
      // Blickrichtung je Weg: die Richtung der GANZEN Fahrt (Start zum Ziel),
      // nicht die der einzelnen Kurve -- die Kamera dreht sich einmal in die
      // Reiserichtung und haelt sie dann.
      kurse = wege.map(function (w) {
        const a = w.p[0], b = w.p[w.p.length - 1];
        return kurs(b[0] - a[0], b[1] - a[1]);
      });
      blick = orte.map(function (o, i) { return (i ? kurse[i - 1] : kurse[0]) + 3; });
      kams = orte.map(function (o, i) {
        return glieder(i) ? gruppenKam(i, W, H, 0)
                          : { x: o[0], y: o[1], z: o[2], dist: NAH.dist, pitch: NAH.pitch, bearing: blick[i] };
      });

      const alle = orte.slice();
      wege.forEach(function (w) { alle.push.apply(alle, w.p); });
      // Mehr Rand bei breiten, flachen Strecken: in der Schraegsicht wirkt
      // der vordere (untere) Teil groesser und liefe sonst aus dem Bild.
      const breit = Math.min(1, Math.max(0, (W / H) - 1.2));
      /* Laeuft die Reise fast nur nach Norden (The Mountains: Alpen bis
         Sylt), bliebe von der Uebersicht ein schmaler Streifen mit viel
         Schwarz daneben. Dann liegt die Karte quer: Norden rechts, die
         Reise laeuft von links nach rechts durchs Bild. */
      const quer = einpassen(alle, 22, -90, 1, W, H).dist < 0.6 * einpassen(alle, 22, 0, 1, W, H).dist;
      const kursU = quer ? -90 : 0;
      /* Hochkant liegen oben "Karte ueberspringen", unten Pfeile und Datum
         ueber der Karte: dort mehr Abstand, sonst stiessen beide Enden der
         Reise an die Knoepfe und ihre Namen fielen weg. */
      uebersicht = einpassen(alle, 22, kursU, 1.12 + 0.25 * breit, W, H, 1, W < H ? 0.8 : 1);
      gross = einpassen(alle, 30, kursU - 8, 1.3 + 0.25 * breit, W, H);
      /* Mit Seenebel: Auf schmaleren Schirmen (iPad) fuellte die Route allein
         das Bild, der Nebel laege ganz ausserhalb. Uebersicht und Schlussbild
         reichen deshalb mindestens so weit, dass der groesste Teil des klaren
         Gebiets im Bild liegt -- und mit ihm der Nebel an seinem Rand. Am
         breiten Schirm zeigen sie ohnehin mehr, dort aendert sich nichts. */
      if (CFG.nebel) {
        const N = CFG.nebel, a = geo(N.klar[0], N.klar[1]), b = geo(N.klar[2], N.klar[3]);
        const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, f = W >= H ? 1.15 : W / H > 0.6 ? 1.05 : 0.8;
        const umfeld = alle.concat([[a[0], a[1]], [a[0], b[1]], [b[0], a[1]], [b[0], b[1]]].map(function (e) {
          return [mx + (e[0] - mx) * f, my + (e[1] - my) * f, 0];
        }));
        const u2 = einpassen(umfeld, 22, kursU, 1, W, H), g2 = einpassen(umfeld, 30, kursU - 8, 1.1, W, H);
        if (u2.dist > uebersicht.dist) uebersicht = u2;
        if (g2.dist > gross.dist) gross = g2;
        /* "hoch": die Uebersicht blickt um diesen Anteil ihres Abstands
           weiter nach Norden. Skye rueckt vom oberen Rand weg, darueber
           bleibt Platz fuer den Nebel, der nur noch seine Nordspitzen
           streift; unten war ohnehin viel Raum. */
        if (N.hoch) uebersicht.y += (geo(0, 58)[1] > geo(0, 57)[1] ? 1 : -1) * N.hoch * uebersicht.dist;
      }
      // Die Karte loest sich um die Reise herum im Dunkel auf, nicht am
      // Rand des Datenausschnitts.
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      alle.forEach(function (p) {
        x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]);
      });
      mitte = [(x0 + x1) / 2, (y0 + y1) / 2];
      // Nicht zu schmal, wenn die Reise fast nur in eine Richtung geht
      // (The South: Innsbruck -> Venedig liegt fast genau Nord-Sued).
      const hx = (x1 - x0) * 0.78, hy = (y1 - y0) * 0.78;
      const hmin = CFG.halbMin || 70;
      halb = [Math.max(hmin, hx, hy * 0.75), Math.max(hmin, hy, hx * 0.75)];
      // ... aber innerhalb der Daten bleiben, sonst entsteht dort eine Kante.
      halb = [Math.min(halb[0], D.kopf.groesse[0] * 0.44), Math.min(halb[1], D.kopf.groesse[1] * 0.44)];

      /* Ablauf. "laenge" ist Scrollstrecke in Einheiten von 32 % der
         Fensterhoehe. Lange Fahrten bekommen etwas mehr Weg, aber nur
         logarithmisch -- 260 km sollen nicht fuenfmal so lang dauern wie 50. */
      fluege = kams.slice(1).map(function (b, i) {
        const a = kams[i];
        return flugBauen([a.x, a.y], [b.x, b.y], a.dist * BREITE, b.dist * BREITE);
      });
      /* Scrollweg je Fahrt nach der Laenge der Flugbahn (S): so bleibt die
         Bewegung je Radschritt bei jeder Fahrt gleich ruhig. */
      // Ohne Tage (Alpenkarten) steht jeder Ort fuer einen "Tag": die
      // Beschriftung zeigt dann den Ort statt eines Datums.
      const JE = TAGE ? TAGE.je : orte.map(function (o, i) { return [i, i]; });
      phasen = [{ art: 'start', laenge: 0.5 }];
      orte.forEach(function (o, i) {
        const tg = JE[i];
        phasen.push({ art: 'fahrt', von: i - 1, nach: i, tagA: i ? JE[i - 1][1] : (TAGE ? 0 : -1), tagB: tg[0],
                      laenge: i ? 0.5 + 0.32 * fluege[i - 1].S : 1.2 });
        // Hat eine Station Bilder, bleibt man etwas laenger -- Zeit zum Ansehen.
        const nb = CFG.medien && CFG.medien[i] ? CFG.medien[i].length : 0;
        phasen.push({ art: 'halt', ort: i, tagA: tg[0], tagB: tg[1],
                      laenge: 0.75 + 0.35 * (tg[1] - tg[0]) + (nb ? 0.35 : 0) });
      });
      phasen.push({ art: 'weit', tagA: JE[orte.length - 1][1], tagB: TAGE ? ANZAHL - 1 : -1, laenge: 1.5 });
      phasen.push({ art: 'ende', laenge: 0.7 });
      let s = 0;
      phasen.forEach(function (p) { p.ab = s; s += p.laenge; });
      EINHEITEN = s;
      halteBauen();
      if (!reducedMotion) lauf.style.setProperty('--einheiten', EINHEITEN.toFixed(2));
      ueberGeo = null; ueberNeu = true;

    }

    /* Ein Flug von Kamera A nach B (fl aus flugBauen, f von 0 bis 1);
       setzt die Kamera in k und gibt zurueck, wie weit sie am Boden ist. */
    // e: Verlauf der Fahrt (0..1); ohne Angabe sanft an- und auslaufend.
    function fliegen(k, A, B, fl, f, bA, bB, e) {
      if (e === undefined) e = glatt(f);
      const s = fl.S * e;
      const anteil = fl.u1 > 0 ? fl.u(s) / fl.u1 : e;
      let dist = fl.w(s) / BREITE, gipfel = fl.wMax / BREITE;
      // Abstand am Boden der Fahrt: nah, bei einer Sammelstation hoeher.
      const basis = logMix(A.dist, B.dist, anteil);
      /* Ueberblick: unterwegs steigt die Kamera weiter auf als die
         Flugbahn allein verlangt -- bei langen Strecken bis zur ganzen
         Uebersicht, damit man sieht, wo in der Reise man gerade ist; bei
         kurzen Wegen entsprechend weniger. */
      if (CFG.ueberflug) {
        const g = Math.min(1, fl.u1 / CFG.ueberflug);
        const spitze = logMix(NAH.dist, Math.max(NAH.dist, uebersicht.dist * 0.9), g);
        const lA = Math.log(A.dist), lB = Math.log(B.dist), lP = Math.max(Math.log(spitze), lA, lB);
        let l2, c;
        if (Math.max(lA, lB) < lP - 0.3) {
          // Von nah zu nah: ein Bogen hinauf zum Ueberblick und wieder hinab.
          l2 = Math.log(logMix(basis, Math.max(basis, spitze), Math.sin(Math.PI * e)));
          c = 0.25 * Math.sin(Math.PI * e);
        } else {
          /* Liegt Start oder Ziel schon so hoch (Klick aus der Uebersicht),
             hat die Hoehe genau einen Gipfel und geht sonst nur in eine
             Richtung. Mit dem Bogen sank die Kamera dort erst, stieg wieder
             zum Ueberblick und sank erneut: der Zoom pumpte hin und her. */
          const em = (lP - lA) / Math.max(1e-6, (lP - lA) + (lP - lB));
          l2 = e < em ? lA + (lP - lA) * stufe5(0, em, e) : lP + (lB - lP) * stufe5(em, 1, e);
          c = 0.25 * Math.pow(Math.sin(Math.PI * e), 2);
        }
        /* Weiches Maximum (in Logarithmen): ein hartes knickte die Steig-
           geschwindigkeit dort, wo die Bahn den Ueberblick ueberholt. An
           Start und Ziel ist es exakt, dort sind beide gleich. */
        const l1 = Math.log(dist);
        dist = Math.exp((l1 + l2 + Math.sqrt((l1 - l2) * (l1 - l2) + c * c)) / 2);
        gipfel = Math.max(gipfel, Math.exp(lP));
      }
      /* Wie weit oben (0..1), im Verhaeltnis gemessen: erst eine Verdopplung
         des Abstands gilt als ganz oben. Bei kurzen Spruengen (in einer
         Sammelstation) kippte die Neigung sonst in drei Bildern um. */
      const oben = Math.max(0, Math.min(1, Math.log(dist / basis) / Math.max(Math.LN2, Math.log(gipfel / basis))));
      k.x = mix(A.x, B.x, anteil); k.y = mix(A.y, B.y, anteil); k.z = mix(A.z, B.z, anteil);
      k.dist = dist; k.pitch = mix(mix(A.pitch, B.pitch, anteil), 22, glatt(Math.min(1, oben * 1.3)));
      /* Drehen nach der Zeit, nicht nach dem Weg: der Weg laeuft in der
         Mitte am schnellsten, dort drehte das Bild mit ueber 200 Grad/s. */
      k.bearing = winkelMix(bA, bB, stufe(0.1, 0.9, e));
      return anteil;
    }

    /* ---- Kamera und Zustand fuer einen Stand auf der Zeitachse ---- */
    function zustand(u) {
      let i = 0;
      while (i < phasen.length - 1 && u >= phasen[i].ab + phasen[i].laenge) i++;
      const ph = phasen[i];
      const f = Math.max(0, Math.min(1, (u - ph.ab) / ph.laenge));
      const k = { namen: 0, dampf: 0, tag: TAGE ? 0 : -1, sicht: 0, ort: -1, weg: -1, wegL: 0, sand: 0, weh: 0, alleHell: 0,
                  vf: 0, vA: -1, vB: -1, vt: 0, kommt: -1 };
      function setze(c) { k.x = c.x; k.y = c.y; k.z = c.z; k.dist = c.dist; k.pitch = c.pitch; k.bearing = c.bearing; }
      if (ph.art === 'start') {
        setze(uebersicht); k.bearing += 3 * f; k.namen = 1;
      } else if (ph.art === 'halt') {
        const n = ph.tagB - ph.tagA + 1, g = glieder(ph.ort);
        const c = kamFuer(ph.ort);
        k.vf = 1; k.vA = k.vB = k.kommt = ph.ort;
        setze({ x: c.x, y: c.y, z: c.z, dist: c.dist, pitch: c.pitch, bearing: c.bearing - 3 + 6 * f });
        k.gruppe = g;
        /* Bei zwei (oder vier) Tagen liegt der Halt genau auf der Grenze
           zwischen zwei Tagen -- dort zeigt er den frueheren, sonst kippte
           das Datum mit jedem Rundungsrest (etwa nach dem Drehen). */
        k.tag = ph.tagA + Math.max(0, Math.min(n - 1, Math.floor(f * n - 1e-4)));
        k.sicht = stufe(0.1, 0.26, f) * (1 - stufe(0.8, 0.95, f));
        k.ort = ph.ort; k.weg = ph.ort - 1; k.wegL = 1e9; k.dampf = 0.4;
        const ga = gruppeVon(ph.ort);
        if (ga >= 0) { k.auslaufAb = ga; k.auslauf = ph.ort === ga ? stufe(0, 0.25, f) : 1; }
      } else if (ph.art === 'fahrt' && ph.von < 0) {          // aus der Uebersicht herein
        const e = glatt(f), c = kams[0];
        setze({ x: mix(uebersicht.x, c.x, e), y: mix(uebersicht.y, c.y, e), z: mix(0, c.z, e),
                dist: logMix(uebersicht.dist, c.dist, e), pitch: mix(uebersicht.pitch, c.pitch, e),
                bearing: winkelMix(uebersicht.bearing + 3, c.bearing - 3, e) });
        if (!TAGE) k.tag = f > 0.5 ? 0 : -1;
        k.namen = 1 - stufe(0, 0.5, f);
        k.vf = e; k.vA = k.vB = k.kommt = 0;
      } else if (ph.art === 'fahrt') {                          // von Ort zu Ort
        /* Ein Kartenflug nach van Wijk & Nuij -- dieselbe Bahn, die grosse
           Kartendienste fuer ihr "Hinfliegen" nehmen: erst steigt die Kamera
           ueber dem Startort auf, dann zieht sie hoch oben hinueber, zuletzt
           senkt sie sich ueber dem Ziel. Die Formel haelt die GEFUEHLTE
           Geschwindigkeit ueberall gleich: nah am Boden bewegt sich die
           Kamera kaum, oben legt sie weite Strecken zurueck, und im Bild
           sieht beides gleich ruhig aus. Vorher zog sie in mittlerer Hoehe
           die Strasse entlang -- viel Bewegung dicht ueber dem Gelaende, das
           wirkte wie eine Achterbahn. Oben blickt sie fast senkrecht herab,
           gedreht wird nur dort, wo die Drehung kaum auffaellt. */
        const w = wege[ph.von], A = kamFuer(ph.von), B = kamFuer(ph.nach);
        const fl = glieder(ph.von) || glieder(ph.nach) ? flugBauen([A.x, A.y], [B.x, B.y], A.dist * BREITE, B.dist * BREITE) : fluege[ph.von];
        const anteil = fliegen(k, A, B, fl, f, A.bearing + 3, B.bearing - 3);
        k.vf = 1; k.vA = ph.von; k.vB = k.kommt = ph.nach; k.vt = anteil;
        k.tag = Math.round(mix(ph.tagA, ph.tagB, anteil));
        k.weg = ph.von; k.wegL = w.len * anteil; k.dampf = 1;
        const ga = gruppeVon(ph.von);
        if (ga >= 0) { k.auslaufAb = ga; k.auslauf = gruppeVon(ph.nach) === ga ? 1 : 1 - stufe(0, 0.6, anteil); }
      } else if (ph.art === 'weit') {                           // ins grosse Bild
        const e = glatt(Math.min(1, f / 0.6)), c = kamFuer(kams.length - 1);
        k.vf = 1 - e; k.vA = k.vB = kams.length - 1;
        setze({ x: mix(c.x, gross.x, e), y: mix(c.y, gross.y, e), z: mix(c.z, 0, e),
                dist: logMix(c.dist, gross.dist, e), pitch: mix(c.pitch, gross.pitch, e),
                bearing: winkelMix(c.bearing + 3, gross.bearing, e) });
        k.tag = TAGE ? Math.round(mix(ph.tagA, ph.tagB, Math.min(1, f * 1.4))) : (f > 0.4 ? -1 : ph.tagA);
        k.weg = wege.length - 1; k.wegL = 1e9;
        // Waehrend die Kamera noch aufsteigt, beginnt die Route vom Ende her
        // zurueckzulaufen; was sie hinter sich laesst, zerfaellt zu Sand.
        k.sand = glatt(stufe(0.3, 1, f));
        k.alleHell = stufe(0.4, 0.9, f);
        k.namen = stufe(0.5, 0.9, f);
      } else {                                                  // Ende: stehen lassen
        setze(gross); k.bearing += 2 * f;
        k.tag = TAGE ? ANZAHL - 1 : -1; k.weg = wege.length - 1; k.wegL = 1e9; k.sand = 1; k.weh = f; k.alleHell = 1; k.namen = 1;
      }
      return k;
    }

    /* ---- WebGL: die Landschaft ---- */
    let gl = null, prog = null, loc = {}, puf = {}, W = 1, H = 1, PR = 1, ctx2 = null;
    /* Guete-Stufen fuer schwache Rechner: Anteil der Aufloesung, mit der die
       Grafikkarte zeichnet, und wie fein das Netz des Gelaendes ist.
       Kommt die Fahrt nicht ueber rund 50 Bilder je Sekunde, geht es eine
       Stufe herunter (siehe guete()). GPR ist das Verhaeltnis Zeichenpuffer
       zu CSS-Pixeln. Die Ortsnamen bleiben immer scharf. Die zweite Zahl:
       jeder wievielte Punkt des Gelaendenetzes. */
    const GUETE = [[1, 1], [0.8, 1], [0.66, 2], [0.5, 2], [0.4, 4]];
    let gStufe = 0, GPR = 1;
    const GRUND = CFG.grund;
    let NORDY = 1;      // +1, wenn Norden in Weltkoordinaten nach +y zeigt (gesetzt mit den Daten)
    /* Wohin die Karte in der Ferne und am Rand ausblendet: mit Seenebel in
       den Nebel, sonst ins Dunkel des Grundes. Schwarz soll bei Nebel nirgends
       zu sehen sein, auch nicht hinter dem Rand der Kartendaten. */
    const FERNE = CFG.nebel ? CFG.nebel.farbe : GRUND;

    /* ---- Shader im Voraus uebersetzen ----
       Das Uebersetzen der Shader dauert auf Windows-Laptops (ANGLE/Direct3D)
       schnell einige hundert Millisekunden. Frueher wurde nach jedem einzelnen
       Shader sofort nach dem Ergebnis gefragt -- der Hauptthread stand dann
       jedes Mal still, bis der Treiber fertig war, einer nach dem anderen,
       mitten im Aufgehen der Projektseite.
       Jetzt werden alle Programme gleich beim Oeffnen angestossen, noch
       waehrend die Kartendaten laden, und niemand wartet darauf: mit
       KHR_parallel_shader_compile fragt die Seite nur nach, ob sie schon
       fertig sind, ohne anzuhalten. Erst dann wird die Karte eingerichtet. */
    let vorrat = new Map();
    function glKontext() {
      if (gl) return gl;
      const opt = { antialias: true, alpha: false, depth: true, powerPreference: 'high-performance' };
      gl = glc.getContext('webgl2', opt) || glc.getContext('webgl', opt);
      return gl;
    }
    function glZwei() { return typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext; }
    // Uebersetzen und verbinden, ohne nach dem Ergebnis zu fragen.
    function glBauen(vs, fs) {
      const pr = gl.createProgram();
      [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(function (q) {
        const s = gl.createShader(q[0]);
        gl.shaderSource(s, q[1]); gl.compileShader(s);
        gl.attachShader(pr, s);
      });
      gl.linkProgram(pr);
      return pr;
    }
    // Aus dem Vorrat, sonst jetzt bauen. Geprueft wird beim Aufrufer (LINK_STATUS).
    function glProgramm(vs, fs) {
      const k = vs + '\u0000' + fs;
      const pr = vorrat.get(k);
      if (pr) { vorrat.delete(k); return pr; }
      return glBauen(vs, fs);
    }
    /* Texturen des Gelaendes. grau: nur ein Kanal (Schattenbild, Kueste),
       gelesen wird Rot. Mit WebGL 2 als R8: LUMINANCE legt der Treiber unter
       Windows (D3D11) als RGBA an, das 8192er Schattenbild belegte so rund
       340 MB statt 85 MB -- und Chrome hatte keinen Platz mehr fuer die
       Bilder der Tafel (sie blieben schwarz). */
    function gelTextur(quelle, breite, grau) {
      const zwei = glZwei(), an = gl.getExtension('EXT_texture_filter_anisotropic');
      const t = gl.createTexture(), f = grau ? (zwei ? gl.RED : gl.LUMINANCE) : gl.RGB;
      const fi = grau && zwei ? gl.R8 : f;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      if (breite) gl.texImage2D(gl.TEXTURE_2D, 0, fi, breite, 1, 0, f, gl.UNSIGNED_BYTE, quelle);
      else gl.texImage2D(gl.TEXTURE_2D, 0, fi, f, gl.UNSIGNED_BYTE, quelle);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      if (breite) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      else {
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(an.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
      }
      return t;
    }
    /* Die Gelaendebilder vorab hochladen, jedes in einer eigenen ruhigen
       Luecke: am Stueck hielt das die Seite rund 250 ms an, oft mitten im
       Scrollen auf die Karte zu. gelaendeStarten nimmt sie dann fertig. */
    let texVorrat = new Map();
    function texturenVorab(ruhig) {
      if (!GEL || !glKontext() || !(glZwei() || gl.getExtension('OES_standard_derivatives'))) return Promise.resolve();
      const auftraege = [];
      GEL.teile.forEach(function (b) {
        if (b.form) auftraege.push([b.form, false]);
        if (b.rel) auftraege.push([b.rel, true]);
        if (b.kueste) auftraege.push([b.kueste, true]);
      });
      return auftraege.reduce(function (p, a) {
        return p.then(ruhig).then(function () {
          if (!gl.isContextLost() && !texVorrat.has(a[0])) texVorrat.set(a[0], gelTextur(a[0], 0, a[1]));
        });
      }, Promise.resolve());
    }
    // Alle Programme anstossen, die die Karte brauchen wird.
    function glAnstossen() {
      if (!glKontext() || vorrat.size) return;
      const zwei = glZwei();
      const liste = [[LAND_VS, LAND_FS]];
      if (zwei || gl.getExtension('OES_standard_derivatives')) liste.push(meerQuellen(zwei));
      if (CFG.nebel) liste.push(nebelQuellen());
      if (CFG.gelaende && (zwei || gl.getExtension('OES_standard_derivatives'))) liste.push(gelaendeQuellen(zwei));
      const hp = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
      if ((zwei || gl.getExtension('EXT_blend_minmax')) && hp && hp.precision >= 23) {
        liste.push([VS_BAND, FS_BAND], [VS_DECK, FS_DECK], [VS_SAND, FS_SAND], [VS_ORT, FS_ORT]);
      }
      liste.forEach(function (q) { vorrat.set(q[0] + '\u0000' + q[1], glBauen(q[0], q[1])); });
    }
    // Erfuellt, sobald alle angestossenen Programme fertig sind -- ohne zu blockieren.
    function glFertig() {
      return new Promise(function (fertig) {
        const ext = gl && gl.getExtension('KHR_parallel_shader_compile');
        if (!ext) { fertig(); return; }
        (function pruefen() {
          let alle = true;
          vorrat.forEach(function (pr) { if (alle && !gl.getProgramParameter(pr, ext.COMPLETION_STATUS_KHR)) alle = false; });
          if (alle || gl.isContextLost()) fertig(); else requestAnimationFrame(pruefen);
        })();
      });
    }

    /* Wo Land und Meer zum Rand ihrer Daten hin ausblenden. Mit Seenebel
       erst ganz aussen: dort liegt schon die dichte Randlage, und das
       Rechteck schimmerte sonst als gerade Linie durch den Nebel. */
    const KANTE = CFG.nebel ? '0.96' : '0.88';
    const LAND_VS =
        'attribute vec2 aP; uniform mat4 uM; uniform float uZ; uniform float uQ; uniform vec2 uVers; varying vec3 vW;' +
        'void main(){ vec3 w = vec3(aP / uQ + uVers, uZ); vW = w; gl_Position = uM * vec4(w, 1.0); }';
    /* Luftperspektive aus der Naehe (siehe nahDunst), fuer Gelaende, Meeresgrund
       und Wasserlinien gleich -- braucht uAuge. uDu: Staerke, Weite,
       Hoehe, Beginn; uDuF: Farbe. */
    const DUNST_GLSL = 'uniform vec4 uDu; uniform vec3 uDuF;' +
      'float dunst(vec3 p){ return uDu.x * (1.0 - exp(-max(length(p - uAuge) - uDu.w, 0.0) / uDu.y)) * exp(-max(p.z, 0.0) / uDu.z); }' +
      'vec3 dunstMisch(vec3 c, vec3 p){ return mix(c, uDuF, dunst(p)); }';
    const LAND_FS =
        '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n' +
        'uniform vec3 uF; uniform float uA; uniform vec3 uAuge; uniform vec3 uGrund; uniform vec2 uNebel; uniform vec2 uHalb; uniform vec2 uMitte; uniform vec2 uRand; varying vec3 vW;' +
        'void main(){' +
        '  vec3 c = uF;' +
        '  float n = smoothstep(uNebel.x, uNebel.y, length(vW - uAuge));' +
        /* Die Karte hat keinen Rand: um die Reise herum loest sie sich im
           Grund auf, wie ein Bild, das aus dem Dunkel kommt. */
        /* Keine runde Ausblendung mehr um die Reise -- sie machte den groessten
           Teil des Bildes schwarz, die Karte klein und rund wie ein Globus.
           Die Karte fuellt jetzt das Bild und laeuft nur ganz am Rand ihrer
           Daten weich aus. */
        '  float e = smoothstep(' + KANTE + ', 0.995, max(abs(vW.x) / uRand.x, abs(vW.y) / uRand.y));' +
        '  float m = max(n, e);' +
        '  gl_FragColor = vec4(mix(c, uGrund, m), uA * (1.0 - 0.7 * m));' +
        '}';

    function glStarten() {
      if (!glKontext()) return false;
      prog = glProgramm(LAND_VS, LAND_FS);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
      gl.useProgram(prog);
      ['uM', 'uZ', 'uQ', 'uVers', 'uF', 'uA', 'uAuge', 'uGrund', 'uNebel', 'uHalb', 'uMitte', 'uRand'].forEach(function (n) {
        loc[n] = gl.getUniformLocation(prog, n);
      });
      loc.aP = gl.getAttribLocation(prog, 'aP');

      puf.v = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, puf.v);
      gl.bufferData(gl.ARRAY_BUFFER, D.pos, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc.aP);
      puf.t = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, puf.t);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, D.tri, gl.STATIC_DRAW);
      puf.l = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, puf.l);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, D.lin, gl.STATIC_DRAW);

      NORDY = geo(0, 58)[1] > geo(0, 57)[1] ? 1 : -1;
      meerStarten();
      nebelStarten();
      gelaendeStarten();
      ueberStarten();
      gl.useProgram(prog);
      gl.uniform1f(loc.uQ, D.kopf.q);
      gl.uniform3fv(loc.uGrund, FERNE);
      gl.uniform2f(loc.uRand, D.kopf.groesse[0] / 2, D.kopf.groesse[1] / 2);
      gl.clearColor(FERNE[0], FERNE[1], FERNE[2], 1);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.polygonOffset(1, 1);
      return true;
    }

    /* ---- Das Wasser lebt ----
       Wie auf den Seekarten des 18. Jahrhunderts liegen um jede Kueste feine
       Wasserlinien, eine neben der anderen, nach aussen immer schwaecher.
       Hier bewegen sie sich: ganz langsam wandern sie von der Kueste weg,
       wie eine Duenung -- eine Linie braucht rund 14 Sekunden fuer ihren
       Abstand. Darunter ziehen grosse, weiche Flecken sehr langsam ueber
       das Meer, als wuerde Licht auf dem Wasser wandern.
       Gezeichnet wird das auf einer einzigen Flaeche ueber dem Meeresgrund;
       wie weit ein Punkt von der Kueste entfernt ist, steht in einem kleinen
       Graustufenbild, das mit der Karte geladen wird. Werden die Linien auf
       dem Bildschirm zu dicht (weit weg), blenden sie aus, statt zu flimmern. */
    let meer = null;
    function meerQuellen(zwei) {
      const kopfV = zwei ? '#version 300 es\n' : '';
      const kopfF = zwei ? '#version 300 es\n' : '#extension GL_OES_standard_derivatives : enable\n';
      const ein = zwei ? 'in' : 'attribute', raus = zwei ? 'out' : 'varying', rein = zwei ? 'in' : 'varying';
      const vs = kopfV + ein + ' vec2 aW; uniform mat4 uM; uniform float uQ; uniform float uZ; ' + raus + ' vec3 vW;' +
        'void main(){ vW = vec3(aW / uQ, uZ); gl_Position = uM * vec4(vW, 1.0); }';
      const fs = kopfF + 'precision highp float;' + '\n#define TX ' + (zwei ? 'texture' : 'texture2D') + '\n' +
        'uniform sampler2D uAbst; uniform vec2 uGroesse; uniform vec2 uTexN; uniform float uKm; uniform float uT;' +
        'uniform vec3 uAuge; uniform vec2 uNebel; uniform vec2 uHalb; uniform vec2 uMitte; uniform vec4 uWelle; uniform vec3 uTinte; uniform vec2 uRand;' + DUNST_GLSL +
        rein + ' vec3 vW;' + (zwei ? 'out vec4 aus;' : '') +
        /* Eine Linie ist immer gut einen Bildpunkt breit, auch ganz von
           nahem -- frueher wuchs sie mit dem Abstand der Linien mit und
           wurde beim Heranzoomen breit und unscharf. */
        'float linie(float p){ float w = fwidth(p); float a = abs(fract(p + 0.5) - 0.5);' +
        '  return (1.0 - smoothstep(0.35 * w, 1.35 * w, a)) * (1.0 - smoothstep(0.1, 0.28, w)); }' +
        /* Das Abstandsbild ist grob (rund 340 m je Punkt). Linear gelesen
           knicken die Linien an jedem Bildpunkt, von nahem laufen sie dann
           ineinander; kubisch (B-Spline aus vier Zugriffen) liegen sie glatt. */
        'float abst(vec2 uv){ vec2 st = uv * uTexN - 0.5, i = floor(st), f = st - i;' +
        '  vec2 f2 = f * f, f3 = f2 * f;' +
        '  vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0, w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;' +
        '  vec2 w2 = (1.0 + 3.0 * f + 3.0 * f2 - 3.0 * f3) / 6.0, w3 = f3 / 6.0;' +
        '  vec2 g0 = w0 + w1, g1 = w2 + w3;' +
        '  vec2 h0 = (i - 0.5 + w1 / g0) / uTexN, h1 = (i + 1.5 + w3 / g1) / uTexN;' +
        '  return g0.y * (g0.x * TX(uAbst, h0).r + g1.x * TX(uAbst, vec2(h1.x, h0.y)).r)' +
        '       + g1.y * (g0.x * TX(uAbst, vec2(h0.x, h1.y)).r + g1.x * TX(uAbst, h1).r); }' +
        'float zuf(vec2 i){ return fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453); }' +
        'float rausch(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);' +
        '  return mix(mix(zuf(i), zuf(i + vec2(1.0, 0.0)), f.x), mix(zuf(i + vec2(0.0, 1.0)), zuf(i + vec2(1.0, 1.0)), f.x), f.y); }' +
        'void main(){' +
        '  vec2 uv = vec2(vW.x / uGroesse.x + 0.5, 0.5 - vW.y / uGroesse.y);' +
        '  float d = abst(uv) * uKm;' +
        '  if (d < 0.06) discard;' +
        '  float fein = linie(d / uWelle.x - uT * 0.071) * exp(-d / uWelle.z);' +
        '  float grob = linie(d / uWelle.y - uT * 0.022) * exp(-d / uWelle.w);' +
        '  float n = rausch(vW.xy * 0.03 + vec2(uT * 0.018, uT * 0.011));' +
        '  float n2 = rausch(vW.xy * 0.09 - vec2(uT * 0.025, -uT * 0.02));' +
        '  float leben = 0.55 + 0.6 * n + 0.25 * n2;' +
        '  float weg = 1.0 - max(smoothstep(uNebel.x, uNebel.y, length(vW - uAuge)),' +
        '                        smoothstep(' + KANTE + ', 0.995, max(abs(vW.x) / uRand.x, abs(vW.y) / uRand.y)));' +
        // im Dunst verblassen die Linien mit dem Grund, sonst laegen sie scharf darauf
        '  float a = ((0.22 * fein + 0.15 * grob) * leben + 0.035 * n * n) * weg * (1.0 - dunst(vW));' +
        '  ' + (zwei ? 'aus' : 'gl_FragColor') + ' = vec4(uTinte, a);' +
        '}';
      return [vs, fs];
    }
    function meerStarten() {
      const zwei = glZwei();
      if (!zwei && !gl.getExtension('OES_standard_derivatives')) return;
      const q = meerQuellen(zwei);
      try {
        const pr = glProgramm(q[0], q[1]);
        if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return;
        const m = { prog: pr, loc: {} };
        ['uM', 'uQ', 'uZ', 'uAbst', 'uGroesse', 'uTexN', 'uKm', 'uT', 'uAuge', 'uNebel', 'uHalb', 'uMitte', 'uWelle', 'uTinte', 'uRand', 'uDu', 'uDuF'].forEach(function (n) {
          m.loc[n] = gl.getUniformLocation(pr, n);
        });
        m.aW = gl.getAttribLocation(pr, 'aW');
        const gx = Math.round(D.kopf.groesse[0] / 2 * D.kopf.q), gy = Math.round(D.kopf.groesse[1] / 2 * D.kopf.q);
        m.puf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, m.puf);
        gl.bufferData(gl.ARRAY_BUFFER, new Int16Array([-gx, -gy, gx, -gy, -gx, gy, gx, gy]), gl.STATIC_DRAW);
        m.meer = D.kopf.stufen[0] < 0;       // Karten ohne Meer brauchen die Flaeche nicht
        m.tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, m.tex);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, D.kopf.tex[0], D.kopf.tex[1], 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, D.tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.useProgram(pr);
        gl.uniform1i(m.loc.uAbst, 0);
        gl.uniform2f(m.loc.uGroesse, D.kopf.groesse[0], D.kopf.groesse[1]);
        gl.uniform1f(m.loc.uKm, D.kopf.texKm);
        gl.uniform2f(m.loc.uTexN, D.kopf.tex[0], D.kopf.tex[1]);
        gl.uniform1f(m.loc.uQ, D.kopf.q);
        gl.uniform4fv(m.loc.uWelle, CFG.wellen);
        gl.uniform3fv(m.loc.uTinte, CFG.tinteGl);
        gl.uniform2f(m.loc.uRand, D.kopf.groesse[0] / 2, D.kopf.groesse[1] / 2);
        meer = m;
      } catch (e) { meer = null; }
    }

    /* Uhr der Wasserlinien: sie wandern in Kilometern. Aus der Naehe ist ein
       Kilometer viel groesser auf dem Schirm, die Linien liefen dort mit
       gleicher Uhr um ein Vielfaches schneller und wirkten unruhig. Nah
       laeuft die Uhr deshalb langsamer -- auf dem Schirm etwa so schnell
       wie in der Uebersicht. Mitgezaehlt statt skaliert: kein Sprung. */
    let wellenUhr = 0, wellenZuletzt = -1;
    function wellenZeit(zeitS, k) {
      const dt = wellenZuletzt < 0 ? 0 : zeitS - wellenZuletzt;
      wellenZuletzt = zeitS;
      const f = uebersicht ? Math.max(0.04, Math.min(1, Math.pow(k.dist / uebersicht.dist, 0.85))) : 1;
      if (dt > 0) wellenUhr += Math.min(dt, 0.5) * f;          // Pause: kein Sprung
      return wellenUhr;
    }
    // Ohne "see": die Meeresflaeche; mit "see": die Flaeche dieses Sees.
    function wasser(k, cam, zeitS, see, z) {
      if (!meer || (!see && !meer.meer)) return;
      gl.useProgram(meer.prog);
      gl.uniform1f(meer.loc.uZ, see ? z : -0.001);
      gl.uniformMatrix4fv(meer.loc.uM, false, new Float32Array(cam.M));
      gl.uniform1f(meer.loc.uT, wellenZeit(zeitS, k));
      gl.uniform3fv(meer.loc.uAuge, cam.auge);
      gl.uniform2f(meer.loc.uNebel, k.dist * 1.3, k.dist * 3.4);
      dunstSetzen(meer.loc, k);
      gl.uniform2f(meer.loc.uHalb, halb[0], halb[1]);
      gl.uniform2f(meer.loc.uMitte, mitte[0], mitte[1]);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, meer.tex);
      gl.enableVertexAttribArray(meer.aW);
      gl.enable(gl.BLEND); gl.depthMask(false);
      if (see) {
        gl.bindBuffer(gl.ARRAY_BUFFER, puf.v);
        gl.vertexAttribPointer(meer.aW, 2, gl.SHORT, false, 0, see.v[0] * 4);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, puf.t);
        gl.drawElements(gl.TRIANGLES, see.t[1] - see.t[0], gl.UNSIGNED_SHORT, see.t[0] * 2);
      } else {
        gl.bindBuffer(gl.ARRAY_BUFFER, meer.puf);
        gl.vertexAttribPointer(meer.aW, 2, gl.SHORT, false, 0, 0);
        gl.disable(gl.DEPTH_TEST);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.enable(gl.DEPTH_TEST);
      }
      gl.depthMask(true);
      if (meer.aW !== loc.aP) gl.disableVertexAttribArray(meer.aW);
      gl.useProgram(prog);
      gl.enableVertexAttribArray(loc.aP);
    }

    /* ---- Seenebel ----
       Wie auf einer Aufnahme vom Meer her: um die Reise ist die Luft klar,
       nach aussen ziehen Schwaden auf, erst leicht, dann immer dichter, und
       ganz am Rand der Karte geht der Nebel in das Dunkel ueber, in dem die
       Karte endet. Jede Lage ist eine flache Ebene ueber der ganzen Karte;
       die Tiefe der Grafikkarte laesst Berge durch sie hindurchstossen --
       so liegt der Nebel auf dem Wasser und in den Taelern, wie Seenebel.
       Die Schwaden ziehen sehr langsam, jede Lage in eigenem Tempo.
       Im klaren Gebiet verwirft der Shader den Bildpunkt sofort: an den
       Stationen kostet der Nebel praktisch nichts. */
    let nebel = null;
    function nebelQuellen() {
      const vs = 'attribute vec2 aW; uniform mat4 uM; uniform float uQ; uniform float uZ; varying vec3 vW;' +
        'void main(){ vW = vec3(aW / uQ, uZ); gl_Position = uM * vec4(vW, 1.0); }';
      const fs = GENAU +
        'uniform sampler2D uRausch; uniform vec4 uKlar; uniform float uRund; uniform vec2 uNord; uniform vec3 uSchnitt; uniform float uWeich; uniform float uT; uniform vec2 uVersatz; uniform float uDichte; uniform vec4 uBand; uniform float uDunst;' +
        'uniform float uRandLage; uniform vec3 uFarbe; uniform vec3 uBoden; uniform vec2 uRand; uniform vec2 uDrift; uniform vec2 uWind; uniform vec3 uSchwelle; varying vec3 vW;' +
        'uniform sampler2D uFormI; uniform sampler2D uFormA; uniform vec4 uBoxI; uniform vec4 uBoxA; uniform float uHz; uniform float uGel; uniform float uNah;' +
        'uniform vec3 uAuge;' + DUNST_GLSL +
        'vec4 T(vec2 q){ return texture2D(uRausch, q); }' +
        /* Hoehe des Gelaendes unter dem Punkt (wie im Gelaende-Netz). Die
           Nebellagen sind flache Ebenen: wo ein Huegel durch sie stiess,
           schnitt er sie hart ab wie Pappe. Jetzt laeuft der Nebel aus,
           bevor das Gelaende ihn erreicht -- er liegt in den Taelern. */
        'float bodenH(vec2 p){ vec2 ui = (p - uBoxI.xy) / (uBoxI.zw - uBoxI.xy), ua = clamp((p - uBoxA.xy) / (uBoxA.zw - uBoxA.xy), 0.0, 1.0);' +
        /* Nur auf Land (Gruen: Abstand zur Kueste, 0,5 ist die Kueste) --
           das grobe Formbild aussen (gut 400 m je Punkt) verschmiert kleine
           Inseln zu kilometerbreiten Buckeln im Meer. */
        '  vec2 fi = texture2D(uFormI, clamp(ui, 0.0, 1.0)).rg, fa = texture2D(uFormA, ua).rg;' +
        '  float hi = fi.r * smoothstep(0.502, 0.53, fi.g), ha = fa.r * smoothstep(0.502, 0.53, fa.g);' +
        '  float drin = step(0.0, ui.x) * step(ui.x, 1.0) * step(0.0, ui.y) * step(ui.y, 1.0);' +
        '  return mix(ha, hi, drin) * uHz; }' +
        // Stufen gegeneinander gedreht, damit sich kein Raster abzeichnet
        'const mat2 R1 = mat2(0.8, -0.6, 0.6, 0.8); const mat2 R2 = mat2(-0.28, 0.96, -0.96, -0.28);' +
        'float grob(vec2 q){ return 0.4 * T(q * 0.45 + 0.13).b + 0.25 * T(R1 * q * 0.92 + 0.37).a + 0.155 * T(R2 * q * 1.87 + 0.61).g; }' +
        // die feinen Stufen, im Mittel 0.0965
        'float fein(vec2 q){ return 0.096 * T(R1 * q * 3.81 + 0.19).b + 0.06 * T(R2 * q * 7.7 + 0.83).a + 0.037 * T(R1 * q * 15.6 + 0.47).g; }' +
        // Abstand zum klaren Gebiet (Kasten mit gerundeten Ecken, innen negativ), dazu die schraege Kante
        'float klar(vec2 q, float w){ vec2 m = (uKlar.xy + uKlar.zw) * 0.5, h = (uKlar.zw - uKlar.xy) * 0.5 - uRund;' +
        '  vec2 a = abs(q - m) - h;' +
        /* nach Norden wird der Nebel schneller dicht (uNord.x: Vorzeichen von
           Norden, .y: Faktor) -- so steil, dass seine Front eine gerade Linie
           wurde; w (km) verschiebt sie dort zu Buchten und Zungen */
        '  if ((q.y - m.y) * uNord.x > 0.0) a.y = (a.y - w) * uNord.y;' +
        '  return max(length(max(a, 0.0)) + min(max(a.x, a.y), 0.0) - uRund, dot(uSchnitt.xy, q) - uSchnitt.z); }' +
        'void main(){' +
        '  vec2 p = vW.xy;' +
        // Boden unter dem tiefsten Meer, in dessen Farbe
        '  if (uRandLage > 1.5) { gl_FragColor = vec4(dunstMisch(uBoden, vW), 1.0); return; }' +
        /* Aus der Naehe laeuft er knapper aus: die unterste Lage (40 m)
           erreichte mit 0.2 selbst ueber offenem Meer nur drei Viertel ihrer
           Dichte, der Nebel blieb dort ein duenner Schleier. */
        '  float fz = uGel > 0.5 && uRandLage < 0.5 ? smoothstep(-0.02, 0.2 - 0.12 * uNah, vW.z - bodenH(p)) : 1.0;' +
        '  if (fz < 0.004) discard;' +
        /* Seenebel, keine Wolken: eine flache Schicht ohne Licht und
           Schatten. Das Feld ist ein Rauschen in sechs Stufen, von grossen
           Schwaden bis zu Fasern von wenigen Bildpunkten -- erst die feinen
           Stufen geben dem Nebel seine Textur, sonst wirkt er unscharf.
           Vom Wind getragen und zweifach verwirbelt: die Schwaden rollen sich
           ein und aendern beim Ziehen ihre Form. Wo das Feld ueber einer
           Schwelle liegt, liegt Nebel, der Rand franst in feinen Fasern aus;
           sonst nichts: klare Luft behaelt ihren vollen Kontrast. Im klaren
           Gebiet liegt die Schwelle hoch (vereinzelte Schwaden), draussen
           niedrig, dort schliesst sich der Nebel zu einer Decke. */
        '  vec2 a = p - uDrift, d1 = vec2(-uWind.y, uWind.x);' +
        // in Windrichtung nur wenig gezogen: staerker wurden Striche daraus
        '  vec2 s = vec2(dot(a, uWind) * 0.82, dot(a, d1));' +
        '  vec4 v = T(s * 0.0024 + uVersatz * 0.31 + uT * vec2(0.0013, -0.0008));' +
        '  vec2 q = s * 0.012 + uVersatz + (v.rg - 0.5) * (0.5 - 0.2 * uNah);' +
        // zweite, kleinere Verwirbelung: rollt die Schwaden ein
        // aus der Naehe kaum noch: dort sahen die eingerollten Schwaden aus wie Abgase
        '  q += (T(q * 1.3 + 0.71 - uT * vec2(0.0011, 0.0007)).rg - 0.5) * 0.14 * (1.0 - 0.75 * uNah);' +
        /* Welle fuer die Raender (Formen von etwa 5 bis 15 km): das grobe v
           ist so gross, dass es eine Front nur als Ganzes verschob -- sie
           blieb eine Linie wie mit dem Lineal. */
        '  float wl = 0.6 * T(s * 0.008 + 0.21).g + 0.4 * T(s * 0.02 + 0.53).r;' +
        /* Randlage: ueber allen Bergen, zum Rand der Daten hin ganz dicht
           (gerundet, dicht schon bevor sie enden), mit derselben Textur. */
        '  if (uRandLage > 0.5) {' +
        '    vec2 rr = abs(p) / uRand; rr = rr * rr * rr;' +
        '    float r = pow(rr.x + rr.y, 0.3333);' +
        '    if (r < 0.6) discard;' +
        '    float n = grob(q) + fein(q);' +
        /* ihr Rand folgt der rechteckigen Datengrenze und war oben eine Linie
           wie mit dem Lineal: deshalb kraeftig wellig, ganz aussen sicher dicht */
        '    float w = clamp((v.b - 0.5) * 0.3 + (wl - 0.5) * 0.5, -0.15, 0.1);' +
        '    float f = max(smoothstep(0.76, 0.94, r + w + (n - 0.5) * 0.3), smoothstep(0.93, 0.98, r));' +
        '    if (f <= 0.0) discard;' +
        '    gl_FragColor = vec4(uFarbe * (0.84 + 0.45 * (n - 0.5) + 0.7 * (fein(q * 1.7 + 0.29) - 0.0965)), f);' +
        '    return;' +
        '  }' +
        '  float sd = klar(p, 36.0 * smoothstep(0.25, 0.75, wl) - 4.0) + (v.b - 0.5) * 110.0 + (wl - 0.5) * 40.0;' +
        '  float dd = smoothstep(-30.0, uWeich, sd);' +
        // Baender am unteren und oberen Rand: dort schliesst er sich frueher
        '  float bd = max(smoothstep(0.0, 1.0, clamp((p.y - uBand.x) * uBand.y, 0.0, 1.0)),' +
        '                 smoothstep(0.0, 1.0, clamp((p.y - uBand.z) * uBand.w, 0.0, 1.0)));' +
        '  float dicht = max(dd, 0.75 * bd);' +
        '  float th = mix(uSchwelle.x, uSchwelle.y, dicht) + uSchwelle.z;' +
        /* Dunst (nur die unterste Lage): ein dunkler Schleier, der dem Nebel
           weit voraus ueber dem Wasser liegt und zu ihm hin dichter wird. So
           geht das Meer in den Nebel ueber, statt dass eine helle Schicht
           mit Kante darauf liegt. */
        '  float hz = 0.0;' +
        '  if (uDunst > 0.0) hz = uDunst * max(smoothstep(-90.0, uWeich, sd + (v.a - 0.5) * 70.0), 0.7 * bd) * (0.7 + 0.6 * v.g);' +
        '  vec3 hc = uFarbe * 0.5;' +
        // stufenweise: wo schon die groben Stufen weit unter der Schwelle liegen, sofort verwerfen (nur Dunst)
        '  float n = 0.4 * T(q * 0.45 + 0.13).b;' +
        '  hz *= fz;' +
        '  float tu = th - 0.08;' +
        '  if (n + 0.55 < tu && dd < 0.6) { if (hz < 0.004) discard; gl_FragColor = vec4(hc, hz); return; }' +
        '  n += 0.25 * T(R1 * q * 0.92 + 0.37).a + 0.155 * T(R2 * q * 1.87 + 0.61).g;' +
        '  if (n + 0.22 < tu && dd < 0.6) { if (hz < 0.004) discard; gl_FragColor = vec4(hc, hz); return; }' +
        '  float fe = fein(q);' +
        '  n += fe;' +
        // im klaren Gebiet laufen die einzelnen Schwaden weicher aus, keine scharfen Splitter
        '  float f = smoothstep(th - 0.08, th + 0.16 + 0.12 * (1.0 - dicht), n);' +
        // draussen die Decke, auch sie aus derselben Textur
        '  f = max(f, smoothstep(0.6, 1.0, dd) * smoothstep(0.22, 0.6, n));' +
        /* Duenner Nebel ist dunkel und laesst das Wasser durch, erst der
           dichte Kern wird hell -- er waechst aus dem Dunst, statt als helle
           Flaeche darauf zu liegen. Die feinen Fasern nur leise im Inneren. */
        '  float kern = smoothstep(th - 0.02, th + 0.3, n);' +
        '  vec3 c = uFarbe * (0.7 + 0.4 * kern + 0.4 * (fe - 0.0965));' +
        '  float fa = f * mix(0.6, 1.0, kern) * uDichte * fz;' +
        '  float ga = fa + hz * (1.0 - fa);' +
        '  if (ga < 0.004) discard;' +
        '  gl_FragColor = vec4((c * fa + hc * hz * (1.0 - fa)) / ga, ga);' +
        '}';
      return [vs, fs];
    }
    /* Rauschen fuer den Nebel, einmal vorab gerechnet und nahtlos
       kachelbar: weisses Rauschen, dreimal mit einem Kasten weichgezeichnet
       (das ist fast ein Gauss) -- richtungslos, ohne das Raster, das das
       alte Werterauschen in Quadraten zeigte. Vier unabhaengige Felder in
       den vier Farbkanaelen: Verwirbelung und drei Groessen. Auf gleiche
       Streuung gebracht, damit Schwellen ueberall gleich wirken. */
    function nebelRauschen(N) {
      const out = new Uint8Array(N * N * 4);
      let r = 7;
      let saat = 7;
      function zz() { saat = (saat * 16807) % 2147483647; return saat / 2147483647; }
      const a = new Float32Array(N * N), b = new Float32Array(N * N);
      function kasten(von, nach, dx, dy) {
        for (let z = 0; z < N; z++) {
          let sum = 0;
          for (let j = -r; j <= r; j++) { const k = (j + N) % N; sum += von[dx ? z * N + k : k * N + z]; }
          for (let x = 0; x < N; x++) {
            nach[dx ? z * N + x : x * N + z] = sum / (2 * r + 1);
            const raus = (x - r + N) % N, rein = (x + r + 1) % N;
            sum += von[dx ? z * N + rein : rein * N + z] - von[dx ? z * N + raus : raus * N + z];
          }
        }
      }
      for (let c = 0; c < 4; c++) {
        for (let i = 0; i < N * N; i++) a[i] = zz();
        for (let d = 0; d < 3; d++) { kasten(a, b, 1, 0); kasten(b, a, 0, 1); }
        let m = 0, q = 0;
        for (let i = 0; i < N * N; i++) m += a[i];
        m /= N * N;
        for (let i = 0; i < N * N; i++) q += (a[i] - m) * (a[i] - m);
        const sd = Math.sqrt(q / (N * N)) || 1;
        for (let i = 0; i < N * N; i++) out[i * 4 + c] = Math.max(0, Math.min(255, Math.round((0.5 + (a[i] - m) / sd * 0.2) * 255)));
      }
      return out;
    }
    function nebelStarten() {
      if (!CFG.nebel) return;
      const q = nebelQuellen();
      try {
        const pr = glProgramm(q[0], q[1]);
        if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return;
        const n = { prog: pr, loc: {} };
        ['uM', 'uQ', 'uZ', 'uRausch', 'uKlar', 'uRund', 'uNord', 'uSchnitt', 'uWeich', 'uT', 'uVersatz', 'uDichte', 'uBand', 'uDunst', 'uRandLage', 'uFarbe', 'uBoden', 'uRand',
         'uDrift', 'uWind', 'uSchwelle', 'uFormI', 'uFormA', 'uBoxI', 'uBoxA', 'uHz', 'uGel', 'uNah', 'uAuge', 'uDu', 'uDuF'].forEach(function (x) {
          n.loc[x] = gl.getUniformLocation(pr, x);
        });
        n.aW = gl.getAttribLocation(pr, 'aW');
        const gx = Math.round(D.kopf.groesse[0] / 2 * D.kopf.q), gy = Math.round(D.kopf.groesse[1] / 2 * D.kopf.q);
        n.puf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, n.puf);
        gl.bufferData(gl.ARRAY_BUFFER, new Int16Array([-gx, -gy, gx, -gy, -gx, gy, gx, gy]), gl.STATIC_DRAW);
        // Die Randlage reicht viermal so weit wie die Daten.
        n.randPuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, n.randPuf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-4 * gx, -4 * gy, 4 * gx, -4 * gy, -4 * gx, 4 * gy, 4 * gx, 4 * gy]), gl.STATIC_DRAW);
        const N = CFG.nebel, a = geo(N.klar[0], N.klar[1]), b = geo(N.klar[2], N.klar[3]);
        n.tex = gl.createTexture();
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, n.tex);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 128, 128, 0, gl.RGBA, gl.UNSIGNED_BYTE, nebelRauschen(128));
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
        gl.activeTexture(gl.TEXTURE0);
        gl.useProgram(pr);
        gl.uniform1i(n.loc.uRausch, 2);
        gl.uniform1f(n.loc.uQ, D.kopf.q);
        gl.uniform2f(n.loc.uNord, geo(0, 58)[1] > geo(0, 57)[1] ? 1 : -1, N.nord || 1);
        // Der Radius darf das Gebiet nicht ueberragen, sonst schrumpft es zum Kreis.
        gl.uniform1f(n.loc.uRund, Math.min(N.rund || 0, 0.95 * Math.abs(b[0] - a[0]) / 2, 0.95 * Math.abs(b[1] - a[1]) / 2));
        gl.uniform4f(n.loc.uKlar, Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]));
        // Schraege Kante: die Normale zeigt vom klaren Gebiet weg.
        let sn = [0, 0, 1e9];
        if (N.schnitt) {
          const s0 = geo(N.schnitt[0][0], N.schnitt[0][1]), s1 = geo(N.schnitt[1][0], N.schnitt[1][1]);
          const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
          let nx = s1[1] - s0[1], ny = -(s1[0] - s0[0]);
          const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
          let c = nx * s0[0] + ny * s0[1];
          if (nx * mx + ny * my - c > 0) { nx = -nx; ny = -ny; c = -c; }
          sn = [nx, ny, c];
        }
        gl.uniform3f(n.loc.uSchnitt, sn[0], sn[1], sn[2]);
        gl.uniform1f(n.loc.uWeich, N.weich);
        // Baender unten und oben: [Breite ohne Nebel, Breite ganz] (Grad)
        function band(b) {
          if (!b) return [0, 0];
          const y0 = geo(0, b[0])[1], y1 = geo(0, b[1])[1];
          return [y0, 1 / (y1 - y0)];
        }
        const bu = band(N.unten), bo = band(N.oben);
        gl.uniform4f(n.loc.uBand, bu[0], bu[1], bo[0], bo[1]);
        gl.uniform3fv(n.loc.uFarbe, N.farbe);
        gl.uniform3fv(n.loc.uBoden, schichtFarbe(D.kopf.stufen[0], 1));
        gl.uniform2f(n.loc.uRand, D.kopf.groesse[0] / 2, D.kopf.groesse[1] / 2);
        nebel = n;
      } catch (e) { nebel = null; }
    }
    // Boden unter dem tiefsten Meer, im Dunkel des Meeres: vor allem anderen.
    /* Wie nah die Kamera ist: 0 in der Uebersicht, 1 an den Stationen,
       stetig mit der Entfernung -- im Flug blendet alles fliessend um. An den
       Orten liegt der Abstand bei 0,16 bis 0,2 der Uebersicht, dort ist es
       genau 1. */
    function nahWert(k) {
      const rn = uebersicht ? k.dist / uebersicht.dist : 1;
      const tn = Math.max(0, Math.min(1, (0.5 - rn) / 0.28));
      return tn * tn * (3 - 2 * tn);
    }
    function dunstSetzen(L, k) {
      const d = CFG.nebel.nahDunst;
      gl.uniform4f(L.uDu, d.staerke * nahWert(k), d.weite * k.dist, d.hoehe / 1000 * UEBERHOEHUNG, d.ab * k.dist);
      gl.uniform3fv(L.uDuF, d.farbe);
    }
    function nebelBoden(cam, k) {
      if (!nebel) return;
      const n = nebel;
      gl.useProgram(n.prog);
      gl.uniformMatrix4fv(n.loc.uM, false, new Float32Array(cam.M));
      gl.enableVertexAttribArray(n.aW);
      gl.bindBuffer(gl.ARRAY_BUFFER, n.randPuf);
      gl.vertexAttribPointer(n.aW, 2, gl.FLOAT, false, 0, 0);
      gl.uniform1f(n.loc.uRandLage, 2);
      gl.uniform3fv(n.loc.uAuge, cam.auge);
      dunstSetzen(n.loc, k);
      gl.uniform1f(n.loc.uZ, CFG.meerFlach ? -0.002 : (D.kopf.stufen[0] - 50) / 1000 * 2.0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      if (n.aW !== loc.aP) gl.disableVertexAttribArray(n.aW);
      gl.useProgram(prog);
      gl.enableVertexAttribArray(loc.aP);
    }
    /* Wind: im Mittel vom Atlantik (aus Westsuedwest), die Richtung
       schwankt langsam. Der Versatz ist das Integral -- stetig, auch wenn
       die Richtung wechselt. */
    function wind(t) {
      const v = CFG.nebel.wind || 0.6, A = 0.4, T1 = 140;
      const b0 = 0.3, c = Math.cos(b0), s = Math.sin(b0);
      const g = t * v, h = v * A * T1 * (1 - Math.cos(t / T1));
      const w = b0 + A * Math.sin(t / T1);
      return { drift: [c * g - s * h, (s * g + c * h) * NORDY], dir: [Math.cos(w), Math.sin(w) * NORDY] };
    }
    /* Die Uhr des Nebels laeuft aus der Naehe langsamer: in Kilometern
       gleich schnell, zog er an den Stationen zehnmal so schnell ueber den
       Schirm wie in der Uebersicht (rund 30 statt 3 Bildpunkte je Sekunde)
       und wirkte gehetzt. Sie wird Bild fuer Bild aufaddiert, so springt
       der Nebel beim Zoomen nicht. */
    let nebelUhr = 0, nebelZuletzt = -1;
    function nebelZeit(zeitS, k) {
      const dt = nebelZuletzt < 0 ? 0 : zeitS - nebelZuletzt;
      nebelZuletzt = zeitS;
      const f = uebersicht ? Math.max(0.15, Math.min(1, Math.pow(k.dist / uebersicht.dist, 0.8))) : 1;
      if (dt > 0 && dt < 0.5) nebelUhr += dt * f;
      else if (dt >= 0.5) nebelUhr += 0.5 * f;                // Pause: kein Sprung
      return nebelUhr;
    }
    function nebelZeichnen(cam, zeitS, k) {
      if (!nebel) return;
      zeitS = nebelZeit(zeitS, k);
      const n = nebel, N = CFG.nebel;
      gl.useProgram(n.prog);
      gl.uniformMatrix4fv(n.loc.uM, false, new Float32Array(cam.M));
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, n.tex); gl.activeTexture(gl.TEXTURE0);
      gl.enableVertexAttribArray(n.aW);
      gl.uniform1f(n.loc.uRandLage, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, n.puf);
      gl.vertexAttribPointer(n.aW, 2, gl.SHORT, false, 0, 0);
      gl.enable(gl.BLEND); gl.depthMask(false);
      if (gel) {
        const ti = gel.teile[0], ta = gel.teile[gel.teile.length - 1], ri = ti.b.rand, ra = ta.b.rand;
        gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, ti.form);
        gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, ta.form);
        gl.activeTexture(gl.TEXTURE0);
        gl.uniform1i(n.loc.uFormI, 4); gl.uniform1i(n.loc.uFormA, 5);
        gl.uniform4f(n.loc.uBoxI, ri[0], ri[1], ri[2], ri[3]); gl.uniform4f(n.loc.uBoxA, ra[0], ra[1], ra[2], ra[3]);
        gl.uniform1f(n.loc.uHz, CFG.gelaende.hmax / 1000 * UEBERHOEHUNG);
      }
      gl.uniform1f(n.loc.uGel, gel ? 1 : 0);
      const nah = nahWert(k);
      gl.uniform1f(n.loc.uNah, nah);
      const sw = N.schwelle || [0.68, 0.5];
      N.lagen.forEach(function (l, j) {
        /* Aus der Naehe keine Nebellagen: alle Versuche (flache Ebene, Decke,
           Volumen) sahen von nahem billig aus -- Pappe, Watte, Schleier mit
           durchscheinenden Linien. Dort traegt jetzt die Luftperspektive
           (nahDunst) die Tiefe; die Lagen blenden im Flug aus. */
        const dichte = l[1] * (1 - nah);
        if (dichte < 0.004) return;
        // die Lagen ziehen unterschiedlich schnell (Windscherung), auf demselben Feld
        const w = wind(zeitS * (1 + 0.18 * j));
        gl.uniform2f(n.loc.uDrift, w.drift[0], w.drift[1]);
        gl.uniform2f(n.loc.uWind, w.dir[0], w.dir[1]);
        gl.uniform1f(n.loc.uZ, l[0] / 1000 * UEBERHOEHUNG);
        gl.uniform1f(n.loc.uDichte, dichte);
        gl.uniform3f(n.loc.uSchwelle, sw[0], sw[1], l[2] || 0);
        gl.uniform1f(n.loc.uT, zeitS);
        gl.uniform2f(n.loc.uVersatz, 0.013 * j, 0.007 * j);
        gl.uniform1f(n.loc.uDunst, j ? 0 : N.dunst || 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      });
      gl.uniform1f(n.loc.uDunst, 0);
      // Randlage ueber dem hoechsten Berg (Ben Nevis 1,35 km), ganz deckend
      const w = wind(zeitS);
      gl.uniform2f(n.loc.uDrift, w.drift[0], w.drift[1]);
      gl.uniform2f(n.loc.uWind, w.dir[0], w.dir[1]);
      gl.uniform2f(n.loc.uVersatz, 0.05, 0.03);
      gl.bindBuffer(gl.ARRAY_BUFFER, n.randPuf);
      gl.vertexAttribPointer(n.aW, 2, gl.FLOAT, false, 0, 0);
      gl.uniform1f(n.loc.uRandLage, 1);
      gl.uniform1f(n.loc.uZ, 1.5 * UEBERHOEHUNG);
      gl.uniform1f(n.loc.uT, zeitS);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.depthMask(true);
      if (n.aW !== loc.aP) gl.disableVertexAttribArray(n.aW);
      gl.useProgram(prog);
      gl.enableVertexAttribArray(loc.aP);
    }

    function groesse() {
      PR = Math.min(2, window.devicePixelRatio || 1);
      W = halt.clientWidth || 1; H = halt.clientHeight || 1;
      GPR = PR * GUETE[gStufe][0];
      const bw = Math.round(W * GPR), bh = Math.round(H * GPR);
      /* Die Zeichenflaeche der Grafikkarte nur bei echter Aenderung neu
         anlegen: jedes Setzen von width/height legt ihre Puffer (mit
         Kantenglaettung) neu an und wartet dabei auf die Grafikkarte. */
      if (glc.width !== bw || glc.height !== bh) { glc.width = bw; glc.height = bh; }
      linc.width = Math.round(W * PR); linc.height = Math.round(H * PR);
      schildSchluessel = '';
      if (gl) gl.viewport(0, 0, glc.width, glc.height);
      halt.style.setProperty('--zb', zeit.offsetWidth + 'px');
      tafelLinks = 0; masse = {}; sperren = null;
      if (W > H * 1.1) for (let el = tafel; el && el !== halt; el = el.offsetParent) tafelLinks += el.offsetLeft;
    }

    /* Farbe je Schicht, wie ein Farbgrading: tiefes Nachtblau im Tal,
       Schieferblau an den Haengen, oben kuehles Nebelgrau. Dunkler und
       blauer als zuvor (das war ein Tuerkis). Dazu die Route als warme
       Lichtspur -- kaltes Bild, warmes Licht.
       Das Meer bekommt Tiefenschichten wie eine Seekarte: je tiefer, desto
       dunkler, mit ganz feinen Linien an jeder Stufe. So ist es nicht mehr
       leer, sondern hat Grund. */
    const LAND = CFG.land;
    const MEER_FLACH = CFG.wasser;
    function schichtFarbe(lev, hoechste) {
      if (lev < 0) {
        const t = Math.min(1, -lev / 150);
        // "meerTief": wie weit das tiefste Meer zum Dunkel des Grundes geht
        return [0, 1, 2].map(function (c) { return mix(MEER_FLACH[c], GRUND[c] * 1.15, Math.pow(t, 0.7) * (CFG.meerTief || 1)); });
      }
      // "landKurve" < 1 spreizt die niedrigen Hoehen: Kuestenland hebt sich vom Meer ab
      const t = Math.pow(lev / hoechste, CFG.landKurve || 0.9) * (LAND.length - 1);
      const k = Math.min(LAND.length - 2, Math.floor(t)), f = t - k;
      return [0, 1, 2].map(function (c) { return mix(LAND[k][c], LAND[k + 1][c], f); });
    }

    function kamera(k) {
      const br = k.bearing * Math.PI / 180, ph = k.pitch * Math.PI / 180;
      const fx = Math.sin(br), fy = Math.cos(br);
      const t = versatz(k), tx = t[0], ty = t[1];
      const auge = [tx - k.dist * Math.sin(ph) * fx, ty - k.dist * Math.sin(ph) * fy, k.z + k.dist * Math.cos(ph)];
      const V = blickAuf(auge, [tx, ty, k.z], [fx, fy, 0]);
      const P = perspektive(FOV, W / H, k.dist * 0.04, k.dist * 5 + 300);
      return { M: mal(P, V), auge: auge };
    }
    /* Versatz auf dem Schirm (Bildpunkte nach links, nach unten), den der
       Ort zur Tafel hin bekommt: fest je Station, im Flug von der einen zur
       anderen ueberblendet. Ein Direktflug bringt ihn fertig mit (vPx). */
    function versatzPx(k) {
      if (k.vPx) return k.vPx;
      if (!k.vf) return [0, 0];
      const a = mass(k.vA), b = mass(k.vB), t = k.vt;
      function px(m, i) {
        if (!(m.links > 0)) return 0;
        const ziel = glieder(i) ? frei(W, H, m)[0] / 2 : Math.min(0.5 * W, m.links - 0.12 * W);
        return Math.max(0, 0.5 * W - ziel);
      }
      function py(m) { return m.unten > 0 ? Math.max(0, Math.max(0.5 * H, (m.unten + m.frei) / 2) - 0.5 * H) : 0; }
      return [mix(px(a, k.vA), px(b, k.vB), t) * k.vf, mix(py(a), py(b), t) * k.vf];
    }
    // Wohin die Kamera tatsaechlich blickt: der Ort, um den Versatz verschoben.
    function versatz(k) {
      const br = k.bearing * Math.PI / 180, ph = k.pitch * Math.PI / 180;
      const fx = Math.sin(br), fy = Math.cos(br);
      let tx = k.x, ty = k.y;
      const v = versatzPx(k);
      if (v[0] > 0) {
        const s = v[0] / (W / 2) * k.dist * Math.tan(FOV / 2) * W / H;
        tx += fy * s; ty -= fx * s;
      }
      if (v[1] > 0) {
        const s = v[1] / (H / 2) * k.dist * Math.tan(FOV / 2) / Math.max(0.35, Math.cos(ph));
        tx += fx * s; ty += fy * s;
      }
      return [tx, ty];
    }

    /* ---- Gelaende ----
       Zwei Netze: innen (wo die Reise spielt) fein, aussen grob, mit einem
       Loch, wo das innere liegt. Die Hoehe jedes Punkts liest der
       Vertex-Shader aus dem Formbild; Farbe nach Hoehe, Licht aus dem
       Schattenbild, die Kueste aus dem Abstandsfeld -- glatt und scharf
       bei jeder Naehe, mit einer feinen Linie in Tusche. */
    let gel = null;
    function gelaendeQuellen(zwei) {
      const kopf = zwei ? '#version 300 es\n' : '';
      const kopfF = zwei ? '#version 300 es\n' : '#extension GL_OES_standard_derivatives : enable\n';
      const ein = zwei ? 'in' : 'attribute', raus = zwei ? 'out' : 'varying', rein = zwei ? 'in' : 'varying';
      const TX = zwei ? 'texture' : 'texture2D';
      const vs = kopf + ein + ' vec2 aG; uniform mat4 uM; uniform vec4 uBox; uniform sampler2D uForm; uniform float uHz; uniform float uSdf;' +
        raus + ' vec2 vUV; ' + raus + ' vec3 vW;' +
        /* Zur Kueste hin laeuft das Netz auf Meereshoehe aus (auf 400 m):
           sonst lag die Uferlinie mal hoch, mal tief im Dreieck, das Ufer
           stand von der Seite als Saegeblatt da. */
        'void main(){ vUV = aG; vec4 f = ' + (zwei ? 'textureLod(uForm, aG, 0.0)' : 'texture2D(uForm, aG)') + ';' +
        // Blau: ein See in der Naehe -- dort nicht zum Meer hinab, der See liegt flach auf seinem Pegel.
        // (Halbes Blau: eine Insel, siehe "sand".)
        '  float h = f.r * mix(smoothstep(0.0, 0.4, (f.g * 255.0 - 128.0) / 127.0 * uSdf), 1.0, step(0.75, f.b));' +
        '  vW = vec3(mix(uBox.x, uBox.z, aG.x), mix(uBox.y, uBox.w, aG.y), h * uHz + 0.004);' +
        '  gl_Position = uM * vec4(vW, 1.0); }';
      const fs = kopfF + 'precision highp float;' +
        'uniform sampler2D uForm; uniform sampler2D uRel; uniform sampler2D uFarben; uniform sampler2D uKueste; uniform vec4 uKanal; uniform float uSdf; uniform vec4 uLoch[3];' +
        'uniform vec3 uAuge; uniform vec3 uGrund; uniform vec2 uNebel; uniform vec2 uRand; uniform vec4 uUfer; uniform vec4 uLicht; uniform vec3 uSee; uniform vec4 uSand; uniform vec2 uSandH;' + DUNST_GLSL +
        'uniform sampler2D uHoehe; uniform vec2 uHN; uniform vec4 uHL; uniform vec4 uHF; uniform float uHR;' +
        rein + ' vec2 vUV; ' + rein + ' vec3 vW;' + (zwei ? 'out vec4 aus;' : '') +
        /* Genaue Hoehe kubisch (B-Spline aus vier bilinearen Zugriffen): linear
           gelesen knickten die Hoehenlinien an jedem Bildpunkt. */
        'float hoehe(vec2 uv){ vec2 st = uv * uHN - 0.5, i = floor(st), f = st - i;' +
        '  vec2 f2 = f * f, f3 = f2 * f;' +
        '  vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0, w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;' +
        '  vec2 w2 = (1.0 + 3.0 * f + 3.0 * f2 - 3.0 * f3) / 6.0, w3 = f3 / 6.0;' +
        '  vec2 g0 = w0 + w1, g1 = w2 + w3;' +
        '  vec2 h0 = (i - 0.5 + w1 / g0) / uHN, h1 = (i + 1.5 + w3 / g1) / uHN;' +
        '  return g0.y * (g0.x * ' + TX + '(uHoehe, h0).r + g1.x * ' + TX + '(uHoehe, vec2(h1.x, h0.y)).r)' +
        '       + g1.y * (g0.x * ' + TX + '(uHoehe, vec2(h0.x, h1.y)).r + g1.x * ' + TX + '(uHoehe, h1).r); }' +
        /* Abstand zur naechsten Linie im Abstand a, in Geraetepixeln, geteilt
           durch die Linienbreite: am Rechner ein Pixel, bei hoher Dichte
           (Handy) gut halb so breit wie ein CSS-Pixel -- in CSS-Pixeln
           gemessen standen sie dort dreimal so breit, wuchtig neben den
           feinen Linien im Meer. */
        'float naehe(float h, float a, float gw){ return abs(fract(h / a + 0.5) - 0.5) * a / gw / max(1.0, 0.55 / uHF.a); }' +
        'void main(){' +
        // aussen: wo ein inneres Netz liegt, nichts zeichnen
        '  for (int i = 0; i < 3; i++) if (vW.x > uLoch[i].x && vW.x < uLoch[i].z && vW.y < uLoch[i].y && vW.y > uLoch[i].w) discard;' +
        '  vec4 f = ' + TX + '(uForm, vUV);' +
        // Kueste aus dem feinen Kuestenbild (Grau), sonst aus dem Formbild (Gruen)
        '  float sd = (dot(' + TX + '(uKueste, vUV), uKanal) * 255.0 - 128.0) / 127.0 * uSdf;' +
        '  float w = max(fwidth(sd), 1e-5);' +
        '  float land = smoothstep(-0.5 * w, 0.5 * w, sd);' +
        // Wasser in einem See (Blau): als Wasserflaeche malen statt weglassen
        '  float see = step(0.75, f.b) * (1.0 - land);' +
        '  if (land + see < 0.01) discard;' +
        '  vec3 c = ' + TX + '(uFarben, vec2(f.r, 0.5)).rgb;' +
        /* Sand: flache Inseln (halbes Blau, etwa Sylt) in einem hellen Ton --
           im dunklen Grund der Niederungen verschwanden sie sonst ganz. */
        '  float sa = uSand.a * (1.0 - smoothstep(uSandH.x, uSandH.y, f.r)) * smoothstep(0.3, 0.42, f.b) * (1.0 - smoothstep(0.58, 0.7, f.b));' +
        '  c = mix(c, uSand.rgb, sa);' +
        /* Schattenbild: 0,4375 ist ebenes Land. Darunter Schatten (die Farbe
           geht ins Dunkel), darueber Licht (sie wird heller). */
        '  float s = ' + TX + '(uRel, vUV).r / 0.4375;' +
        // Kontrast nur in den Schatten: verstaerkte Lichter machten helle Gipfel fast weiss.
        '  s = min(s, 1.0 + (s - 1.0) * uLicht.w) ;' +
        // Mit Hoehenlinien bleibt nur ein Teil der Schattierung (die Form zeichnen die Linien)
        '  s = mix(1.0, s, uHR);' +
        '  c *= mix(uLicht.x, 1.0, clamp(s, 0.0, 1.0)) + uLicht.y * max(s - 1.0, 0.0);' +
        '  c += uLicht.z * vec3(0.16, 0.17, 0.19) * max(s - 1.15, 0.0);' +
        /* Uferlinie: ein Pixel breit und halb so kraeftig wie die alte
           Stufenkante -- die feine Kueste hat viel mehr Buchten, kraeftiger
           umrahmt sie jede Insel und macht der Route Konkurrenz. */
        /* Hoehenlinien: im Abstand a (Meter), passend zum Massstab an genau
           diesem Bildpunkt (Meter je CSS-Pixel) -- in der Ferne gröber, sonst
           wurden flache Huegel dort zu Kringeln. Stufen 10, 20, 40 ... m;
           die Linien, die beim naechsten Schritt wegfallen (nicht auf 2a),
           blenden mit t aus, so kommen und gehen sie stufenlos. Wo sie
           enger als ein paar Bildpunkte stuenden (steile Hänge), werden sie
           leiser; unter a/2 (Kueste) und auf ebenen Flaechen (Seen liegen
           flach auf ihrem Pegel) keine. */
        '  if (uHL.w > 0.5) {' +
        '    float mpp = max(fwidth(vW.x), fwidth(vW.y)) * 1000.0 / uHF.a;' +
        '    float st = max(0.0, log2(uHL.x * mpp / 10.0)), a = 10.0 * exp2(floor(st)), t = smoothstep(0.0, 1.0, fract(st));' +
        '    float hm = hoehe(vUV), gw = max(fwidth(hm), 1e-4);' +
        '    float l1 = 1.0 - smoothstep(0.3, 1.0, naehe(hm, a, gw));' +
        '    float l2 = 1.0 - smoothstep(0.3, 1.0, naehe(hm, 2.0 * a, gw));' +
        '    float l4 = 1.0 - smoothstep(0.4, 1.3, naehe(hm, 4.0 * a, gw));' +
        '    float l8 = 1.0 - smoothstep(0.4, 1.3, naehe(hm, 8.0 * a, gw));' +
        '    float lin = max(l2, l1 * (1.0 - t));' +
        '    float idx = max(l8, l4 * (1.0 - t));' +
        '    float dicht = smoothstep(2.5, 6.0, a / gw * uHF.a);' +
        // zum Rand des feinen Bereichs hin aus (dort geht es ins grobe Gelaende ueber)
        '    vec2 rd = min(vUV, 1.0 - vUV);' +
        '    float eben = smoothstep(0.004, 0.012, gw / (mpp * uHF.a));' +
        '    float k = (lin + 0.5 * idx) * dicht * eben * smoothstep(0.3 * a, 0.7 * a, hm) * land * smoothstep(0.0, 0.04, min(rd.x, rd.y));' +
        '    c = mix(c, uHF.rgb, clamp(k * uHL.z, 0.0, 1.0));' +
        '  }' +
        '  float u = 1.0 - smoothstep(0.25 * w, 0.85 * w, abs(sd - 0.7 * w));' +
        '  c = dunstMisch(mix(mix(c, uSee, see), uUfer.rgb, u * uUfer.a * 0.45), vW);' +
        '  float n = smoothstep(uNebel.x, uNebel.y, length(vW - uAuge));' +
        '  float e = smoothstep(' + KANTE + ', 0.995, max(abs(vW.x) / uRand.x, abs(vW.y) / uRand.y));' +
        '  float m = max(n, e);' +
        '  ' + (zwei ? 'aus' : 'gl_FragColor') + ' = vec4(mix(c, uGrund, m), (land + see) * (1.0 - 0.7 * m));' +
        '}';
      return [vs, fs];
    }
    // Hoehe (m) an einem Weltpunkt, aus dem feinsten Bereich, der ihn hat.
    function gelaendeHoehe(x, y) {
      const B = GEL.teile;
      for (let i = 0; i < B.length; i++) {
        const b = B[i], r = b.rand;
        const u = (x - r[0]) / (r[2] - r[0]), v = (y - r[1]) / (r[3] - r[1]);
        if (u < 0 || u > 1 || v < 0 || v > 1) continue;
        const N = b.n, H = b.hoehen;
        const px = Math.min(N - 1.001, Math.max(0, u * N - 0.5)), py = Math.min(N - 1.001, Math.max(0, v * N - 0.5));
        const ix = Math.floor(px), iy = Math.floor(py), fx = px - ix, fy = py - iy;
        const a = mix(H[iy * N + ix], H[iy * N + ix + 1], fx), c = mix(H[(iy + 1) * N + ix], H[(iy + 1) * N + ix + 1], fx);
        return mix(a, c, fy) / 255 * CFG.gelaende.hmax;
      }
      return 0;
    }
    // Bilder laden; die Hoehen des Formbilds (Rot) fuer Orte und Route auslesen.
    function gelaendeLaden(warten) {
      const G = CFG.gelaende;
      function bild(name) {
        return new Promise(function (fertig, fehler) {
          const i = new Image();
          i.onload = function () { fertig(i); }; i.onerror = function () { fehler(new Error(name)); };
          i.src = G.basis + name;
        });
      }
      /* Am Rechner das Schattenbild des Reisegebiets in doppelter Groesse
         (8192 Punkte, rund 25 m): die Kamera kommt an den Stationen so nah,
         dass die einfache Groesse weich wirkt. Auf Handy und Tablet die
         einfache -- ein Viertel des Speichers. */
      const gross = !matchMedia('(pointer: coarse)').matches && Math.max(screen.width, screen.height) * (window.devicePixelRatio || 1) >= 1900;
      /* Bereiche: die feinen ("bereiche", bei Schottland nur "innen"), zuletzt
         "aussen" ueber die ganze Karte. "gross": es gibt ein doppelt so
         grosses Schattenbild, "kueste": ein feines Kuestenbild (beides nur
         am Rechner). */
      const teile = (G.bereiche || [Object.assign({ name: 'innen', gross: true, kueste: true }, G.innen)])
        .concat([Object.assign({ name: 'aussen' }, G.aussen)]);
      const liste = [];
      /* Hoehenlinien nur mit WebGL 2 (das genaue Hoehenbild liegt als
         Gleitkomma-Textur vor). Geladen wird vor dem Kontext: gefragt wird
         deshalb, ob der Browser WebGL 2 kennt; laeuft die Karte doch mit
         WebGL 1, bleibt das Bild beim Hochladen liegen. */
      const linien = !!(G.hoehenlinien && typeof WebGL2RenderingContext !== 'undefined');
      teile.forEach(function (e) {
        liste.push(bild('-form-' + e.name + '.png'), bild('-relief-' + e.name + (gross && e.gross ? '-gross' : '') + '.webp'),
                   gross && e.kueste ? bild('-kueste-' + e.name + '.png') : null,
                   linien && e.hoehe ? bild('-hoehe-' + e.name + (gross ? '-gross' : '') + '.webp') : null);
      });
      if (G.abstand !== false) liste.push(bild('-abstand.png'));
      // Ausgelesen (getImageData, bis 60 ms am Stueck) erst in einer ruhigen
      // Luecke -- die Bilder kamen sonst mitten im Aufblenden der Projektseite an.
      return Promise.all(liste).then(warten || function (b) { return b; }).then(function (b) {
        function bereich(form, rel, e) {
          const n = form.naturalWidth, cv = document.createElement('canvas');
          cv.width = cv.height = n;
          const c = cv.getContext('2d', { willReadFrequently: true });
          c.drawImage(form, 0, 0);
          const px = c.getImageData(0, 0, n, n).data, h = new Uint8Array(n * n);
          for (let i = 0; i < n * n; i++) h[i] = px[i * 4];
          // Auf Handy und Tablet ein groeberes Netz (das Licht kommt aus dem Bild, nicht aus dem Netz).
          return { form: form, rel: rel, rand: e.rand, sand: !!e.sand, netz: gross ? e.netz : 4 * Math.round(e.netz * 0.15), n: n, hoehen: h };
        }
        const g = { teile: teile.map(function (e, i) {
          const t = bereich(b[i * 4], b[i * 4 + 1], e);
          if (b[i * 4 + 2]) t.kueste = b[i * 4 + 2];
          if (b[i * 4 + 3]) {
            // Hoehe in Metern: Rot das hohe, Gruen das niedrige Byte, in Stufen von 0,5 m
            const hb = b[i * 4 + 3], n = hb.naturalWidth, cv = document.createElement('canvas');
            cv.width = cv.height = n;
            const c = cv.getContext('2d', { willReadFrequently: true });
            c.drawImage(hb, 0, 0);
            const px = c.getImageData(0, 0, n, n).data, m = new Float32Array(n * n);
            for (let j = 0; j < n * n; j++) m[j] = (px[j * 4] * 256 + px[j * 4 + 1]) * 0.5;
            t.genau = m; t.genauN = n;
          }
          return t;
        }) };
        // Abstand zum Ufer fuer die Wasserlinien, passend zu dieser Kueste
        if (G.abstand !== false) {
          const ab = b[b.length - 1], cv = document.createElement('canvas');
          cv.width = ab.naturalWidth; cv.height = ab.naturalHeight;
          const c = cv.getContext('2d', { willReadFrequently: true });
          c.drawImage(ab, 0, 0);
          const px = c.getImageData(0, 0, cv.width, cv.height).data, abstand = new Uint8Array(cv.width * cv.height);
          for (let i = 0; i < abstand.length; i++) abstand[i] = px[i * 4];
          g.abstand = abstand; g.abstandN = [cv.width, cv.height];
        }
        return g;
      });
    }
    function gelaendeStarten() {
      gel = null;
      if (!GEL) return;
      const zwei = glZwei();
      if (!zwei && !gl.getExtension('OES_standard_derivatives')) return;
      const q = gelaendeQuellen(zwei), pr = glProgramm(q[0], q[1]);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return;
      const g = { prog: pr, loc: {}, teile: [] };
      ['uM', 'uBox', 'uForm', 'uHz', 'uRel', 'uFarben', 'uKueste', 'uKanal', 'uSdf', 'uLoch', 'uAuge', 'uGrund', 'uNebel', 'uRand', 'uDu', 'uDuF', 'uUfer', 'uLicht', 'uSee', 'uSand', 'uSandH', 'uHoehe', 'uHN', 'uHL', 'uHF', 'uHR'].forEach(function (n) {
        g.loc[n] = gl.getUniformLocation(pr, n);
      });
      g.aG = gl.getAttribLocation(pr, 'aG');
      // Vorab hochgeladen (texturenVorab), sonst jetzt.
      function textur(quelle, breite, grau) {
        const v = !breite && texVorrat.get(quelle);
        if (v) { texVorrat.delete(quelle); return v; }
        return gelTextur(quelle, breite, grau);
      }
      // Farbe nach Hoehe: wie die Stufen bisher, nur stufenlos.
      const fb = new Uint8Array(256 * 3), hoechste = D.kopf.stufen[D.kopf.stufen.length - 1];
      for (let i = 0; i < 256; i++) {
        const c = schichtFarbe(Math.max(0.5, Math.min(hoechste, i / 255 * CFG.gelaende.hmax)), hoechste);
        for (let j = 0; j < 3; j++) fb[i * 3 + j] = Math.round(Math.max(0, Math.min(1, c[j])) * 255);
      }
      g.farben = textur(fb, 256);
      /* Netz: Punkte als Anteil 0..1 (16 Bit), Dreiecke in Stuecken zu
         hoechstens 65 536 Punkten. Dazu groebere Netze aus jedem zweiten
         und jedem vierten Punkt (fuer schwache Rechner): dafuer ist die
         Zahl der Zeilen je Stueck durch vier teilbar. */
      function netz(b, loch) {
        const N = b.netz + 1, pos = new Uint16Array(N * N * 2);
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          pos[(y * N + x) * 2] = Math.round(x / (N - 1) * 65535); pos[(y * N + x) * 2 + 1] = Math.round(y / (N - 1) * 65535);
        }
        const r = b.rand, idx = { 1: [], 2: [], 4: [] }, stuecke = [];
        let zeilen = Math.floor(65536 / N) - 1; zeilen -= zeilen % 4;
        function drin(x, y) {
          if (!loch) return false;
          const wx = mix(r[0], r[2], x / (N - 1)), wy = mix(r[1], r[3], y / (N - 1));
          return loch.some(function (l) { return wx > l[0] && wx < l[2] && wy < l[1] && wy > l[3]; });
        }
        for (let y0 = 0; y0 < N - 1; y0 += zeilen) {
          const y1 = Math.min(N - 1, y0 + zeilen), st = { v: y0 * N };
          [1, 2, 4].forEach(function (k) {
            const l = idx[k], von = l.length;
            for (let y = y0; y + k <= y1; y += k) for (let x = 0; x + k <= N - 1; x += k) {
              if (drin(x, y) && drin(x + k, y) && drin(x, y + k) && drin(x + k, y + k)) continue;
              const a = (y - y0) * N + x, c = a + k * N;
              l.push(a, c, a + k, a + k, c, c + k);
            }
            st[k] = [von, l.length];
          });
          stuecke.push(st);
        }
        const t = { b: b, pv: gl.createBuffer(), pt: {}, stuecke: stuecke, form: textur(b.form), rel: textur(b.rel, 0, true) };
        if (b.genau && zwei) {
          /* Als R16F (Gleitkomma, mit WebGL 2 immer bilinear lesbar), ohne
             Mipmaps: R16F ist ohne Erweiterung nicht renderbar. */
          t.genau = gl.createTexture();
          gl.bindTexture(gl.TEXTURE_2D, t.genau);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, b.genauN, b.genauN, 0, gl.RED, gl.FLOAT, b.genau);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          t.genauN = b.genauN;
        }
        t.kueste = b.kueste ? textur(b.kueste, 0, true) : t.form;
        gl.bindBuffer(gl.ARRAY_BUFFER, t.pv); gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
        [1, 2, 4].forEach(function (k) {
          t.pt[k] = gl.createBuffer();
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, t.pt[k]); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx[k]), gl.STATIC_DRAW);
        });
        return t;
      }
      const innen = GEL.teile.slice(0, -1), A = GEL.teile[GEL.teile.length - 1], ra = A.rand;
      innen.forEach(function (b) { g.teile.push(netz(b, null)); });
      // Die Loecher im aeusseren Netz liegen etwas innerhalb der inneren Bereiche: am Rand ueberlappen beide.
      const zx = (ra[2] - ra[0]) / A.netz * 1.5, zy = (ra[1] - ra[3]) / A.netz * 1.5;
      g.teile.push(netz(A, innen.map(function (b) { const ri = b.rand; return [ri[0] + zx, ri[1] - zy, ri[2] - zx, ri[3] + zy]; })));
      /* Wo aussen nichts zeichnet: die inneren Bereiche (hoechstens drei),
         um eine halbe aeussere Zelle verkleinert. Endete das aeussere genau
         an der Kante des inneren, lagen beide Raender verschieden hoch (das
         grobe Netz glaettet die Berge) und schraeg von oben gesehen blieb
         dazwischen eine Reihe schwarzer Pixel. So ueberlappen beide auf
         dem schmalen Streifen und die Tiefe entscheidet. */
      /* Ueberlappt ein feiner Bereich einen frueheren (Hebriden und
         Schottland), zeichnet er dort nichts -- bis auf einen schmalen
         Streifen, auf dem wie oben die Tiefe entscheidet. */
      innen.forEach(function (b, i) {
        const t = g.teile[i], l = new Float32Array([1e9, -1e9, -1e9, 1e9, 1e9, -1e9, -1e9, 1e9, 1e9, -1e9, -1e9, 1e9]);
        const cx = (b.rand[2] - b.rand[0]) / b.netz * 0.5, cy = (b.rand[1] - b.rand[3]) / b.netz * 0.5;
        for (let j = 0; j < Math.min(i, 3); j++) {
          const ri = innen[j].rand;
          l.set([ri[0] + cx, ri[1] - cy, ri[2] - cx, ri[3] + cy], j * 4);
        }
        if (i) t.loch = l;
      });
      g.loecher = new Float32Array(12);
      for (let i = 0; i < 3; i++) g.loecher.set(innen[i] ? (function (ri) { return [ri[0] + zx / 3, ri[1] - zy / 3, ri[2] - zx / 3, ri[3] + zy / 3]; })(innen[i].rand) : [1e9, -1e9, -1e9, 1e9], i * 4);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, puf.t);
      gel = g;
      /* Die Bilder liegen jetzt als Texturen auf der Grafikkarte. Hielte die
         Seite sie weiter fest, behielte Chrome sie zusaetzlich entpackt im
         Speicher (das 8192er allein 256 MB) -- dann fehlte der Platz fuer
         die Bilder der Tafel, sie blieben schwarze Felder. Nach einem
         Kontextverlust laedt webglcontextrestored sie neu. */
      GEL.teile.forEach(function (b) { b.form = b.rel = b.kueste = b.genau = null; });
    }
    function gelaendeZeichnen(k, cam) {
      const g = gel, L = g.loc, G = CFG.gelaende, letzter = g.teile.length - 1, keins = new Float32Array([1e9, -1e9, -1e9, 1e9, 1e9, -1e9, -1e9, 1e9, 1e9, -1e9, -1e9, 1e9]);
      gl.useProgram(g.prog);
      gl.uniformMatrix4fv(L.uM, false, new Float32Array(cam.M));
      gl.uniform3fv(L.uAuge, cam.auge);
      gl.uniform2f(L.uNebel, k.dist * 1.3, k.dist * 3.4);
      dunstSetzen(L, k);
      gl.uniform3fv(L.uGrund, FERNE);
      gl.uniform2f(L.uRand, D.kopf.groesse[0] / 2, D.kopf.groesse[1] / 2);
      gl.uniform1f(L.uHz, G.hmax / 1000 * UEBERHOEHUNG);
      gl.uniform1f(L.uSdf, G.sdfKm);
      /* Kontrast der Schattierung nach Abstand: an der Station kraeftig (sonst
         wirken flache Huegel im dunklen Grundton wie Teig), in der
         Uebersicht weich (dort sind es viele kleine Grate, kraeftig sahen
         sie aus wie zerknitterte Folie). */
      const ab = uebersicht ? Math.max(0, Math.min(1, Math.log(k.dist / NAH.dist) / Math.log(uebersicht.dist / NAH.dist))) : 1;
      gl.uniform4f(L.uLicht, G.licht[0], G.licht[1], G.licht[2], mix(G.licht[3], 1, ab));
      const u = CFG.linien.ufer;
      gl.uniform4f(L.uUfer, u[0], u[1], u[2], u[3]);
      gl.uniform3fv(L.uSee, MEER_FLACH);
      const sand = G.sand || [0, 0, 0, 0, 0, 1];
      gl.uniform2f(L.uSandH, sand[4] / G.hmax, sand[5] / G.hmax);
      gl.uniform1i(L.uForm, 0); gl.uniform1i(L.uRel, 1); gl.uniform1i(L.uFarben, 2); gl.uniform1i(L.uKueste, 3); gl.uniform1i(L.uHoehe, 4);
      // Hoehenlinien (Abstand rechnet der Shader je Bildpunkt aus dem Massstab)
      const HL = G.hoehenlinien, dpr = gl.drawingBufferHeight / Math.max(1, H);
      if (HL) gl.uniform4f(L.uHF, HL.farbe[0], HL.farbe[1], HL.farbe[2], 1 / dpr);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, g.farben);
      gl.enable(gl.BLEND); gl.depthMask(true);
      gl.enableVertexAttribArray(g.aG);
      g.teile.forEach(function (t, i) {
        const r = t.b.rand;
        gl.uniform4f(L.uBox, r[0], r[1], r[2], r[3]);
        gl.uniform4fv(L.uLoch, i === letzter ? g.loecher : (t.loch || keins));
        gl.uniform4f(L.uSand, sand[0], sand[1], sand[2], t.b.sand ? sand[3] : 0);
        const mitLinien = !!(HL && t.genau);
        gl.uniform4f(L.uHL, HL ? HL.dichte : 0, 0, HL ? HL.staerke : 0, mitLinien ? 1 : 0);
        gl.uniform1f(L.uHR, mitLinien ? HL.licht : 1);
        gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, mitLinien ? t.genau : t.rel);
        if (mitLinien) gl.uniform2f(L.uHN, t.genauN, t.genauN);
        gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, t.kueste);
        if (t.kueste === t.form) gl.uniform4f(L.uKanal, 0, 1, 0, 0); else gl.uniform4f(L.uKanal, 1, 0, 0, 0);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, t.rel);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t.form);
        gl.bindBuffer(gl.ARRAY_BUFFER, t.pv);
        const schritt = GUETE[gStufe][1];
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, t.pt[schritt]);
        t.stuecke.forEach(function (s) {
          const d = s[schritt];
          gl.vertexAttribPointer(g.aG, 2, gl.UNSIGNED_SHORT, true, 0, s.v * 4);
          gl.drawElements(gl.TRIANGLES, d[1] - d[0], gl.UNSIGNED_SHORT, d[0] * 2);
        });
      });
      if (g.aG !== loc.aP) gl.disableVertexAttribArray(g.aG);
      gl.useProgram(prog);
      gl.enableVertexAttribArray(loc.aP);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, puf.t);
    }

    function landschaft(k, cam, zeitS) {
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix4fv(loc.uM, false, new Float32Array(cam.M));
      gl.uniform3fv(loc.uAuge, cam.auge);
      gl.uniform2f(loc.uNebel, k.dist * 1.3, k.dist * 3.4);
      gl.uniform2f(loc.uHalb, halb[0], halb[1]);
      gl.uniform2f(loc.uMitte, mitte[0], mitte[1]);
      const S = D.kopf.schichten, n = S.length;
      /* Aus der Ferne verschmolzen die Hoehenlinien der Alpen zu Windungen
         wie bei einem Gehirn. Sie verblassen deshalb mit dem Abstand: aus
         der Naehe die feinen Terrassen, aus der Ferne ein ruhiges Relief.
         Kuesten und Seeufer bleiben immer klar. */
      const fern = Math.max(0.1, Math.min(1, NAH.dist * 2.2 / k.dist));
      // Meeresschichten liegen flach knapp unter null, nur zum Stapeln.
      // Meeresschichten deutlich unter dem Land (2 m je Meter Tiefe): mit nur
      // ein, zwei Metern Abstand konnte die Grafikkarte sie aus grosser Hoehe
      // nicht mehr trennen, und das Meer blitzte in Dreiecken durchs Land.
      function hoehe(s) { return s.lev >= 0 ? s.lev / 1000 * UEBERHOEHUNG : s.lev / 1000 * 2.0; }
      function flaeche(s) {
        gl.uniform1f(loc.uZ, hoehe(s));
        // Aus der Ferne ruecken die Farbstufen des Landes zusammen: ein
        // ruhiges Relief statt vieler Flecken. Von nahem volle Terrassen.
        const fb = schichtFarbe(s.lev, S[n - 1].lev);
        if (s.lev > 0) {
          const mi = schichtFarbe(S[n - 1].lev * 0.3, S[n - 1].lev), ru = (1 - fern) * (CFG.ruhe === undefined ? 0.55 : CFG.ruhe);
          gl.uniform3f(loc.uF, mix(fb[0], mi[0], ru), mix(fb[1], mi[1], ru), mix(fb[2], mi[2], ru));
        } else gl.uniform3fv(loc.uF, fb);
        gl.uniform1f(loc.uA, 1);
        // Jede Schicht zaehlt ihre Punkte ab dem eigenen ersten: 16 Bit reichen.
        gl.bindBuffer(gl.ARRAY_BUFFER, puf.v);
        gl.vertexAttribPointer(loc.aP, 2, gl.SHORT, false, 0, s.v[0] * 4);
        gl.disable(gl.BLEND); gl.depthMask(true); gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, puf.t);
        gl.drawElements(gl.TRIANGLES, s.t[1] - s.t[0], gl.UNSIGNED_SHORT, s.t[0] * 2);
        gl.disable(gl.POLYGON_OFFSET_FILL);
      }
      /* Wie geschnittenes Papier: jede Stufe wirft einen schmalen Schatten
         nach Suedosten auf die darunter (Licht von Nordwesten). Gezeichnet
         wird ihre Flaeche, verschoben, knapp ueber der Stufe darunter; wo sie
         selbst liegt, verdeckt die Tiefe den Schatten. So stehen die Berge
         klar gestuft da, statt zu einem Brei zu verschwimmen. */
      function schatten(S, i, k) {
        const c = CFG.schatten, l = c[0] * k.dist;
        gl.enable(gl.BLEND); gl.depthMask(false);
        gl.uniform3f(loc.uF, c[2], c[3], c[4]);
        gl.uniform1f(loc.uA, c[1] * Math.max(0.35, fern));
        gl.uniform2f(loc.uVers, 0.72 * l, -0.69 * l * NORDY);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, puf.t);
        for (let j = i + 1; j < S.length; j++) {
          gl.uniform1f(loc.uZ, hoehe(S[j - 1]) + 0.004 * UEBERHOEHUNG);
          gl.bindBuffer(gl.ARRAY_BUFFER, puf.v);
          gl.vertexAttribPointer(loc.aP, 2, gl.SHORT, false, 0, S[j].v[0] * 4);
          gl.drawElements(gl.TRIANGLES, S[j].t[1] - S[j].t[0], gl.UNSIGNED_SHORT, S[j].t[0] * 2);
        }
        gl.uniform2f(loc.uVers, 0, 0);
      }
      function kante(s) {
        gl.uniform1f(loc.uZ, hoehe(s));
        gl.bindBuffer(gl.ARRAY_BUFFER, puf.v);
        gl.vertexAttribPointer(loc.aP, 2, gl.SHORT, false, 0, s.v[0] * 4);
        // Kante: die Kueste deutlicher, die Hoehenlinien zart.
        gl.enable(gl.BLEND); gl.depthMask(false);
        // Linien im Ton alter Tusche: ein warmes Elfenbein auf dem Nachtblau.
        // Die Kueste (Stufe 0) nur dort betont, wo es ein Meer gibt.
        const li = s.lev < 0 ? CFG.linien.meer : s.lev === 0 && D.kopf.stufen[0] < 0 ? CFG.linien.ufer : CFG.linien.land;
        gl.uniform3f(loc.uF, li[0], li[1], li[2]); gl.uniform1f(loc.uA, li[3] * (li === CFG.linien.ufer ? 1 : fern));
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, puf.l);
        gl.drawElements(gl.LINES, s.l[1] - s.l[0], gl.UNSIGNED_SHORT, s.l[0] * 2);
      }
      /* Das Meer: bei "meerFlach" eine einzige dunkle Flaeche ohne
         Tiefenstufen -- Leere und Weite statt Flecken. Die Becken und
         Kanten des Meeresgrunds wirkten wie riesiger Seetang. Sonst der
         Meeresgrund wie gehabt von tief nach flach, je Stufe Flaeche und
         Kante. Der Boden darunter kommt zuerst: zuletzt gezeichnet, schnitt
         er in die Wasserlinien. */
      nebelBoden(cam, k);
      let i = 0;
      if (CFG.meerFlach) { while (i < n && S[i].lev < 0) i++; }
      else for (; i < n && S[i].lev < 0; i++) { flaeche(S[i]); kante(S[i]); }
      // Zwischen Meeresgrund und Land: das bewegte Wasser.
      if (i < n && S[i].lev === 0) wasser(k, cam, zeitS);
      /* Das Land dagegen von OBEN nach unten. Jede Stufe deckt alles, was
         tiefer liegt; von unten nach oben gezeichnet hat die Grafikkarte in
         den Alpen jeden Bildpunkt bis zu dreizehnmal gefuellt, nur damit die
         naechste Stufe ihn wieder uebermalt. Von oben nach unten erkennt sie
         an der Tiefe, dass ein Punkt schon bedeckt ist, und ueberspringt ihn.
         Die Kanten kommen danach -- die Tiefe verdeckt sie genau dort, wo
         vorher die naechste Stufe sie uebermalt hat. Das Bild bleibt gleich. */
      if (gel) gelaendeZeichnen(k, cam);
      else {
        for (let j = n - 1; j >= i; j--) flaeche(S[j]);
        if (CFG.schatten) schatten(S, i, k);
        for (let j = i; j < n; j++) kante(S[j]);
      }
      gl.depthMask(true);
      seenZeichnen(k, cam, zeitS);
      nebelZeichnen(cam, zeitS, k);
      if (ueber) ueberZeichnen(k, cam);
    }

    /* ---- Seen ----
       Auf ihrer Hoehe, auf der Terrasse, auf der sie liegen: eine Wasser-
       flaeche, darauf dieselben bewegten Wasserlinien wie im Meer, und ein
       Ufer in Tusche. */
    function seenZeichnen(k, cam, zeitS) {
      const L = D.kopf.seen;
      if (!L.length || gel) return;              // mit Gelaende malt dessen Shader die Seen
      L.forEach(function (s) {
        const z = s.lev / 1000 * UEBERHOEHUNG + 0.015;
        gl.uniform1f(loc.uZ, z);
        gl.uniform3fv(loc.uF, MEER_FLACH);
        gl.uniform1f(loc.uA, 1);
        gl.bindBuffer(gl.ARRAY_BUFFER, puf.v);
        gl.vertexAttribPointer(loc.aP, 2, gl.SHORT, false, 0, s.v[0] * 4);
        gl.disable(gl.BLEND); gl.depthMask(true);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, puf.t);
        gl.drawElements(gl.TRIANGLES, s.t[1] - s.t[0], gl.UNSIGNED_SHORT, s.t[0] * 2);
        wasser(k, cam, zeitS, s, z + 0.001);
        gl.uniform1f(loc.uZ, z + 0.002);
        gl.enable(gl.BLEND); gl.depthMask(false);
        const li = CFG.linien.ufer;
        gl.uniform3f(loc.uF, li[0], li[1], li[2]); gl.uniform1f(loc.uA, li[3] * 0.8);
        gl.bindBuffer(gl.ARRAY_BUFFER, puf.v);
        gl.vertexAttribPointer(loc.aP, 2, gl.SHORT, false, 0, s.v[0] * 4);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, puf.l);
        gl.drawElements(gl.LINES, s.l[1] - s.l[0], gl.UNSIGNED_SHORT, s.l[0] * 2);
        gl.depthMask(true);
      });
    }

    /* ---- Linien, Sand und Orte auf der Grafikkarte ----
       Route, Sand und Ortspunkte lagen bisher auf
       einer 2D-Leinwand ueber der Karte. Gemessen war das der teuerste Teil
       jedes Einzelbilds: lange, halbdurchsichtige Linien zeichnet der
       Browser dort muehsam, bei 125 % Anzeigegroesse brauchte die Leinwand
       rund doppelt so lange wie die ganze Landschaft. Jetzt rechnet sie die
       Grafikkarte, im selben Aussehen: gleiche Staerken und Farben, runde
       Enden, die Kantenglaettung je Bildpunkt ausgerechnet wie auf der
       Leinwand, der Schein der Route als dieselbe Gaussglocke wie ihr
       Schatten (shadowBlur 9 = Sigma 4,5 Bildpunkte).
       Ueberlappen sich Stuecke einer halbdurchsichtigen Linie (in Kurven, an
       den Gelenken), duerfen sie nicht doppelt decken -- die Leinwand fuellt
       einen Pfad als Ganzes. Deshalb laufen die Linien erst in zwei eigene
       Bilder, je Linienart ein Farbkanal, der den groessten Wert behaelt
       (MAX). Verschiedene Etappen dagegen hat die Leinwand einzeln gezogen:
       faehrt die Reise eine Strasse zweimal (hin und zurueck), leuchtet sie
       dort doppelt. Das bleibt so -- drei aufeinanderfolgende Etappen liegen
       in drei Kanaelen und addieren sich beim Uebereinanderlegen.
       Ein letzter Schritt legt die Lagen in der alten Reihenfolge ueber die
       Karte: leise Route, Schein, Route.
       Auf der Leinwand bleiben nur die Ortsnamen, und bei Track of Time
       Gleis, Dampf und das Uebrige der Route (dort ist die Strecke kurz).
       Kann ein Geraet etwas davon nicht (sehr alte Grafik), bleibt alles
       auf der Leinwand wie bisher. */
    let ueber = null, ueberNeu = true, ueberGeo = null;
    const UEBER_HOCH = 0.04;                    // wie projizieren(): knapp ueber dem Boden
    function farbe(s) { return s.split(',').map(function (x) { return +x / 255; }); }
    const GENAU = '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n';
    /* Ein Linienstueck als Rechteck, auf dem Bildschirm um die halbe
       Linienstaerke (plus Rand fuer Glaettung oder Schein) verbreitert.
       Liegt ein Ende hinter der Kamera, wird das Stueck dort abgeschnitten;
       "uBis" kuerzt die Route auf den gefahrenen Teil; liegt "uVoll"
       davor, laeuft sie zwischen beiden weich aus. */
    const VS_BAND =
      'attribute vec3 aP0; attribute vec3 aP1; attribute vec2 aEcke; attribute vec2 aL; attribute vec2 aArt;' +
      'uniform mat4 uM; uniform vec2 uPx; uniform float uPR; uniform float uBreite; uniform float uRandPx; uniform float uBis; uniform float uHoch;' +
      'varying vec2 vA; varying vec2 vB; varying vec2 vW0; varying vec2 vW1; varying vec2 vQ; varying vec2 vArt; varying vec2 vL; varying float vH;' +
      'void main(){' +
      '  vec4 c0 = uM * vec4(aP0.xy, aP0.z + uHoch, 1.0), c1 = uM * vec4(aP1.xy, aP1.z + uHoch, 1.0);' +
      '  float t0 = 0.0, t1 = 1.0;' +
      '  if (uBis < aL.y) t1 = (uBis - aL.x) / max(aL.y - aL.x, 1e-6);' +
      '  if (c0.w < 0.01 && c1.w < 0.01) t1 = -1.0;' +
      '  else if (c0.w < 0.01) t0 = max(t0, (0.01 - c0.w) / (c1.w - c0.w));' +
      '  else if (c1.w < 0.01) t1 = min(t1, (0.01 - c0.w) / (c1.w - c0.w));' +
      '  if (t1 <= t0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }' +
      '  vec4 d0 = mix(c0, c1, t0), d1 = mix(c0, c1, t1);' +
      '  vec2 s0 = (d0.xy / d0.w * 0.5 + 0.5) * uPx, s1 = (d1.xy / d1.w * 0.5 + 0.5) * uPx;' +
      '  vec2 r = s1 - s0; float l = length(r); r = l > 1e-4 ? r / l : vec2(1.0, 0.0);' +
      '  vec2 n = vec2(-r.y, r.x);' +
      '  float hw = (uBreite > 0.0 ? uBreite : aArt.y) * uPR * 0.5, ra = hw + uRandPx;' +
      '  vec2 s = (aEcke.y < 0.5 ? s0 - r * ra : s1 + r * ra) + n * aEcke.x * ra;' +
      '  gl_Position = vec4(s / uPx * 2.0 - 1.0, 0.0, 1.0);' +
      '  vA = s0; vB = s1; vQ = vec2(1.0 / d0.w, 1.0 / d1.w);' +
      '  vW0 = mix(aP0.xy, aP1.xy, t0); vW1 = mix(aP0.xy, aP1.xy, t1); vArt = aArt; vH = hw;' +
      '  vL = vec2(mix(aL.x, aL.y, t0), mix(aL.x, aL.y, t1));' +
      '}';
    /* Deckung je Bildpunkt: Abstand zum Stueck (mit runden Enden), als
       Anteil eines Bildpunkts, den die Linie bedeckt. Der Schein ist die
       Linie, mit einer Gaussglocke weichgezeichnet. Hinter "uVoll" (dem
       Kopf der Route) leuchtet sie nur noch um ein Gebiet herum, nach
       aussen schwaecher: uAus = Mitte, Radius, Staerke. */
    const FS_BAND = GENAU +
      'uniform float uModus; uniform float uSigma; uniform vec4 uKanal; uniform vec4 uAus; uniform float uVoll; uniform float uBis;' +
      'varying vec2 vA; varying vec2 vB; varying vec2 vW0; varying vec2 vW1; varying vec2 vQ; varying vec2 vArt; varying vec2 vL; varying float vH;' +
      'float fehler(float x){ float s = sign(x); x = abs(x); float t = 1.0 / (1.0 + 0.3275911 * x);' +
      '  return s * (1.0 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * exp(-x * x)); }' +
      'void main(){' +
      '  vec2 p = gl_FragCoord.xy, ab = vB - vA;' +
      '  float l2 = dot(ab, ab), t = l2 > 1e-6 ? clamp(dot(p - vA, ab) / l2, 0.0, 1.0) : 0.0;' +
      '  float d = length(p - vA - ab * t), v;' +
      '  if (uModus == 1.0) { float k = 0.70710678 / uSigma; v = 0.5 * (fehler((d + vH) * k) - fehler((d - vH) * k)); }' +
      '  else v = clamp(min(d + 0.5, vH) - max(d - 0.5, -vH), 0.0, 1.0);' +
      '  if (uVoll < uBis) { float tp = t * vQ.y / mix(vQ.x, vQ.y, t);' +
      '    if (mix(vL.x, vL.y, tp) > uVoll) v *= uAus.w * (1.0 - smoothstep(0.0, uAus.z, distance(mix(vW0, vW1, tp), uAus.xy))); }' +
      '  gl_FragColor = uKanal * v;' +
      '}';
    /* Die Lagen in der Reihenfolge der Leinwand uebereinander. Bild A:
       leise Route (drei Etappen-Kanaele) und Seekarte; Bild B: Schein (drei
       Etappen-Kanaele) und die gefahrene Route. */
    const VS_DECK = 'attribute vec2 aV; void main(){ gl_Position = vec4(aV, 0.0, 1.0); }';
    const FS_DECK = GENAU +
      'uniform sampler2D uBildA; uniform sampler2D uBildB; uniform vec2 uPx; uniform vec3 uFS; uniform vec3 uFL; uniform vec3 uFG; uniform vec3 uFH; uniform vec3 uDeck;' +
      'vec4 drauf(vec4 o, vec3 f, float a){ return vec4(f * a, a) + o * (1.0 - a); }' +
      'void main(){' +
      '  vec2 q = gl_FragCoord.xy / uPx;' +
      '  vec4 c = texture2D(uBildA, q), g = texture2D(uBildB, q);' +
      '  vec4 o = vec4(uFS * c.a, c.a);' +
      '  o = drauf(o, uFL, c.r * uDeck.x); o = drauf(o, uFL, c.g * uDeck.x); o = drauf(o, uFL, c.b * uDeck.x);' +
      '  o = drauf(o, uFG, g.r * uDeck.y); o = drauf(o, uFG, g.g * uDeck.y); o = drauf(o, uFG, g.b * uDeck.y);' +
      '  o = drauf(o, uFH, g.a * uDeck.z);' +
      '  if (o.a < 0.001) discard;' +
      '  gl_FragColor = o;' +
      '}';
    /* Sand: jedes Korn ein kleines Rechteck, genau wie fillRect auf der
       Leinwand -- Lage, Groesse, Verwehen und Verblassen aus denselben
       festen Zufallswerten, nur jetzt auf der Grafikkarte gerechnet. */
    const VS_SAND =
      'attribute vec3 aP; attribute vec4 aZ; attribute vec2 aZ2;' +
      'uniform mat4 uM; uniform vec2 uPx; uniform float uPR; uniform float uKopf; uniform float uAltN; uniform float uWeh; uniform float uHoch;' +
      'varying vec4 vRect; varying float vA;' +
      'void main(){' +
      '  float alt = min(1.0, (aZ.x - uKopf) / uAltN + 0.15 * uWeh);' +
      '  vec4 c = uM * vec4(aP.xy, aP.z + uHoch, 1.0);' +
      '  if (aZ.x < uKopf || aZ.y < 0.1 + 0.3 * alt || c.w <= 0.01) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); gl_PointSize = 1.0; vA = 0.0; vRect = vec4(0.0); return; }' +
      '  vec2 s = vec2((c.x / c.w * 0.5 + 0.5) * uPx.x, (0.5 - c.y / c.w * 0.5) * uPx.y) / uPR;' +
      '  float weit = 0.3 + 2.2 * alt + 1.2 * uWeh;' +
      '  vec2 o = s + vec2((aZ.z - 0.5) * 2.0 * weit, (aZ2.x - 0.5) * 2.0 * weit);' +
      '  vec2 g = vec2(0.9 + aZ.w * 0.9, 0.9 + aZ2.y * 0.9);' +
      '  vec2 lo = vec2(o.x * uPR, uPx.y - (o.y + g.y) * uPR), hi = vec2((o.x + g.x) * uPR, uPx.y - o.y * uPR);' +
      '  vRect = vec4(lo, hi); vA = 0.85 - 0.3 * alt;' +
      '  gl_Position = vec4((lo + hi) / uPx - 1.0, 0.0, 1.0);' +
      '  gl_PointSize = ceil(max(hi.x - lo.x, hi.y - lo.y)) + 2.0;' +
      '}';
    const FS_SAND = GENAU +
      'uniform vec3 uFarbe; varying vec4 vRect; varying float vA;' +
      'void main(){' +
      '  vec2 p = gl_FragCoord.xy, ov = clamp(min(p + 0.5, vRect.zw) - max(p - 0.5, vRect.xy), 0.0, 1.0);' +
      '  float a = vA * ov.x * ov.y;' +
      '  if (a < 0.001) discard;' +
      '  gl_FragColor = vec4(uFarbe * a, a);' +
      '}';
    // Ortspunkte: Schein (linearer Verlauf bis 26 px), Ring und Punkt.
    const VS_ORT =
      'attribute vec2 aM; attribute vec2 aE; attribute float aH; uniform vec2 uPx; uniform float uPR;' +
      'varying vec2 vM; varying float vH;' +
      'void main(){ vM = aM; vH = aH; gl_Position = vec4((aM + aE * 27.0 * uPR) / uPx * 2.0 - 1.0, 0.0, 1.0); }';
    const FS_ORT = GENAU +
      'uniform float uPR; uniform vec3 uOrt; uniform vec3 uRing; uniform vec3 uPunkt; varying vec2 vM; varying float vH;' +
      'void main(){' +
      '  float r = length(gl_FragCoord.xy - vM), a, d;' +
      '  vec4 o = vec4(0.0);' +
      '  if (vH > 0.01) {' +
      '    a = 0.38 * vH * max(0.0, 1.0 - r / uPR / 26.0); o = vec4(uOrt * a, a);' +
      '    d = abs(r - (4.0 + 5.0 * vH) * uPR);' +
      '    a = 0.5 * vH * clamp(min(d + 0.5, 0.5 * uPR) - max(d - 0.5, -0.5 * uPR), 0.0, 1.0);' +
      '    o = vec4(uRing * a, a) + o * (1.0 - a);' +
      '  }' +
      '  a = (0.55 + 0.45 * vH) * clamp((2.0 + 1.2 * vH) * uPR + 0.5 - r, 0.0, 1.0);' +
      '  o = vec4(uPunkt * a, a) + o * (1.0 - a);' +
      '  if (o.a < 0.001) discard;' +
      '  gl_FragColor = o;' +
      '}';

    function ueberStarten() {
      ueber = null;
      const zwei = glZwei();
      const mm = zwei ? null : gl.getExtension('EXT_blend_minmax');
      const hp = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
      if ((!zwei && !mm) || !hp || hp.precision < 23) return;
      function programm(vs, fs, uni, att) {
        const pr = glProgramm(vs, fs);
        if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error('Programm');
        const p = { prog: pr, loc: {}, att: {} };
        uni.forEach(function (n) { p.loc[n] = gl.getUniformLocation(pr, n); });
        att.forEach(function (n) { p.att[n] = gl.getAttribLocation(pr, n); });
        return p;
      }
      try {
        const u = { max: zwei ? gl.MAX : mm.MAX_EXT, bw: 0, bh: 0 };
        u.band = programm(VS_BAND, FS_BAND, ['uM', 'uPx', 'uPR', 'uBreite', 'uRandPx', 'uBis', 'uVoll', 'uHoch', 'uModus', 'uSigma', 'uKanal', 'uAus'],
                          ['aP0', 'aP1', 'aEcke', 'aL', 'aArt']);
        u.deck = programm(VS_DECK, FS_DECK, ['uBildA', 'uBildB', 'uPx', 'uFS', 'uFL', 'uFG', 'uFH', 'uDeck'], ['aV']);
        u.sand = programm(VS_SAND, FS_SAND, ['uM', 'uPx', 'uPR', 'uKopf', 'uAltN', 'uWeh', 'uHoch', 'uFarbe'], ['aP', 'aZ', 'aZ2']);
        u.ort = programm(VS_ORT, FS_ORT, ['uPx', 'uPR', 'uOrt', 'uRing', 'uPunkt'], ['aM', 'aE', 'aH']);
        // Groessere Punkte fuer den Sand kann (fast) jede Grafik; sonst Sand auf der Leinwand.
        u.sandOk = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1] >= 8;
        u.attrMax = Math.min(16, gl.getParameter(gl.MAX_VERTEX_ATTRIBS));
        u.puf = { weg: gl.createBuffer(), sand: gl.createBuffer(), ort: gl.createBuffer(), drei: gl.createBuffer() };
        gl.bindBuffer(gl.ARRAY_BUFFER, u.puf.drei);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        u.bilder = [gl.createTexture(), gl.createTexture()];
        u.fbs = [gl.createFramebuffer(), gl.createFramebuffer()];
        u.farben = {
          tinte: farbe(CFG.tinte), leise: farbe(CFG.route.leise), schein: farbe(CFG.route.schein), hell: farbe(CFG.route.hell),
          sand: farbe(CFG.route.sand), ort: farbe(CFG.route.ort), ring: farbe(CFG.route.ring), punkt: farbe(CFG.route.punkt)
        };
        ueber = u; ueberNeu = true;
      } catch (e) { ueber = null; }
    }

    /* Die festen Formen fuer die Grafikkarte: je Linienstueck sechs Ecken
       (zwei Dreiecke) mit beiden Enden, Seite, Weglaenge und Deckkraft.
       Gebaut, sobald Wege und Masse feststehen. */
    function ueberFormen() {
      function stuecke(liste) {
        const f = new Float32Array(liste.length * 6 * 12);
        const E = [[-1, 0], [1, 0], [-1, 1], [1, 0], [1, 1], [-1, 1]];
        let o = 0;
        liste.forEach(function (s) {
          for (let j = 0; j < 6; j++) {
            f[o++] = s[0][0]; f[o++] = s[0][1]; f[o++] = s[0][2] || 0;
            f[o++] = s[1][0]; f[o++] = s[1][1]; f[o++] = s[1][2] || 0;
            f[o++] = E[j][0]; f[o++] = E[j][1];
            f[o++] = s[2]; f[o++] = s[3];
            f[o++] = s[4]; f[o++] = s[5];
          }
        });
        return f;
      }
      // Route: jedes Stueck mit der Weglaenge ab Reisebeginn.
      const rt = [], ende = [];
      wege.forEach(function (w, j) {
        for (let i = 0; i < w.p.length - 1; i++) rt.push([w.p[i], w.p[i + 1], wegAb[j] + w.L[i], wegAb[j] + w.L[i + 1], 0, 0]);
        ende.push(rt.length * 6);
      });
      // Sand: dieselben Koerner in derselben Reihenfolge wie auf der Leinwand.
      const sd = [];
      let i = 0;
      wege.forEach(function (w, j) {
        for (let l = 0; l < w.len; l += (CFG.sandSchritt || 0.5), i++) {
          const p = punkt(w, l);
          sd.push(p[0], p[1], p[2], wegAb[j] + l, zufall(i, 1), zufall(i, 2), zufall(i, 3), zufall(i, 4), zufall(i, 5));
        }
      });
      ueberGeo = { weg: stuecke(rt), wegEnde: ende, sand: new Float32Array(sd) };
      ueberNeu = true;
    }

    function ueberHochladen() {
      const u = ueber, g = ueberGeo;
      gl.bindBuffer(gl.ARRAY_BUFFER, u.puf.weg); gl.bufferData(gl.ARRAY_BUFFER, g.weg, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, u.puf.sand); gl.bufferData(gl.ARRAY_BUFFER, g.sand, gl.STATIC_DRAW);
      u.nWeg = g.weg.length / 12; u.wegEnde = g.wegEnde; u.nSand = g.sand.length / 9;
      u.schluessel = null;   // neue Formen: Linienbilder neu zeichnen
      ueberNeu = false;
    }

    function attrAus() { for (let i = 0; i < ueber.attrMax; i++) gl.disableVertexAttribArray(i); }
    function attrSetzen(p, liste, schritt) {
      let o = 0;
      liste.forEach(function (a) {
        const at = p.att[a[0]];
        if (at >= 0) { gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, a[1], gl.FLOAT, false, schritt, o); }
        o += a[1] * 4;
      });
    }
    // Wie projizieren(), aber in Bildpunkten des Zeichenpuffers, y nach oben.
    function geraet(M, p) {
      const x = p[0], y = p[1], z = p[2] + UEBER_HOCH;
      const w = M[3] * x + M[7] * y + M[11] * z + M[15];
      if (w <= 0.01) return null;
      return [((M[0] * x + M[4] * y + M[8] * z + M[12]) / w * 0.5 + 0.5) * glc.width,
              ((M[1] * x + M[5] * y + M[9] * z + M[13]) / w * 0.5 + 0.5) * glc.height];
    }

    function ueberZeichnen(k, cam) {
      const u = ueber, M = new Float32Array(cam.M), BW = glc.width, BH = glc.height, F = u.farben;
      if (ueberNeu) { if (!ueberGeo) ueberFormen(); ueberHochladen(); }
      // Zwei eigene Bilder fuer die Linien, so gross wie der Zeichenpuffer.
      if (u.bw !== BW || u.bh !== BH) {
        let ok = true;
        for (let j = 0; j < 2; j++) {
          gl.bindTexture(gl.TEXTURE_2D, u.bilder[j]);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, BW, BH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          gl.bindFramebuffer(gl.FRAMEBUFFER, u.fbs[j]);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, u.bilder[j], 0);
          ok = ok && gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        if (!ok) { ueber = null; schildSchluessel = ''; return; }
        u.bw = BW; u.bh = BH;
      }
      gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.POLYGON_OFFSET_FILL);
      attrAus();

      const leise = (!CFG.bahn && k.sand < 1) ? (0.26 + 0.34 * k.namen) * (1 - k.sand) : 0;
      /* Die beiden Linienbilder haengen nur an Kamera, Groesse und
         Reisestand -- nicht an der Zeit. Steht die Karte (das Wasser
         bewegt sich weiter, die Linien nicht), sind sie Bild fuer Bild
         dieselben und werden aus dem letzten Bild uebernommen. Das spart
         im Stand den groessten Teil der Arbeit fuer die Linien. */
      const schl = BW + ',' + BH + ',' + GPR + ',' + k.sand + ',' + k.namen + ',' + k.weg + ',' + k.wegL + ',' + (k.auslauf || 0) + ',' + k.auslaufAb + '|' +
                   Array.prototype.join.call(M, ',');
      gl.enable(gl.BLEND);
      if (schl !== u.schluessel) {
        u.schluessel = schl;
        // 1) Linien in die eigenen Bilder: je Art (und Etappe) ein Kanal, der den groessten Wert behaelt.
        gl.clearColor(0, 0, 0, 0);
        gl.bindFramebuffer(gl.FRAMEBUFFER, u.fbs[1]); gl.clear(gl.COLOR_BUFFER_BIT);
        gl.bindFramebuffer(gl.FRAMEBUFFER, u.fbs[0]); gl.clear(gl.COLOR_BUFFER_BIT);
        gl.blendEquation(u.max); gl.blendFunc(gl.ONE, gl.ONE);
        const b = u.band;
        gl.useProgram(b.prog);
        gl.uniformMatrix4fv(b.loc.uM, false, M);
        gl.uniform2f(b.loc.uPx, BW, BH); gl.uniform1f(b.loc.uPR, GPR); gl.uniform1f(b.loc.uHoch, UEBER_HOCH);
        gl.uniform1f(b.loc.uSigma, 4.5);
        function band(puf, von, bis0, breite, bis, modus, kanal, voll) {
          if (bis0 <= von) return;
          gl.bindBuffer(gl.ARRAY_BUFFER, puf);
          attrSetzen(b, [['aP0', 3], ['aP1', 3], ['aEcke', 2], ['aL', 2], ['aArt', 2]], 48);
          gl.uniform1f(b.loc.uBreite, breite); gl.uniform1f(b.loc.uRandPx, modus === 1 ? 13.5 : 1);
          gl.uniform1f(b.loc.uBis, bis); gl.uniform1f(b.loc.uVoll, voll === undefined ? bis : voll); gl.uniform1f(b.loc.uModus, modus);
          gl.uniform4fv(b.loc.uKanal, kanal);
          gl.drawArrays(gl.TRIANGLES, von, bis0 - von);
        }
        function etappe(i) { return [i % 3 === 0 ? 1 : 0, i % 3 === 1 ? 1 : 0, i % 3 === 2 ? 1 : 0, 0]; }
        function ab(i) { return i ? u.wegEnde[i - 1] : 0; }
        if (!CFG.bahn) {
          const kopf = GESAMT * (1 - k.sand);
          if (k.sand < 1) {                                                // leise Route -> A.rgb
            for (let i = 0; i < wege.length; i++) band(u.puf.weg, ab(i), u.wegEnde[i], 1 + 0.4 * k.namen, 1e9, 0, etappe(i));
          }
          if (k.weg >= 0) {                                                // Schein -> B.rgb, Route -> B.a
            let j = Math.min(k.weg, wege.length - 1);
            const voll = Math.min(kopf, wegAb[j] + Math.min(k.wegL, wege[j].len));
            let bis = voll;
            /* Sammelstation: hier hoert die Route nicht an einem Punkt auf
               (das saehe aus wie ein Ort). Alle Wege im Gebiet leuchten
               schon, von seiner Mitte aus nach aussen immer schwaecher. */
            if (k.auslauf > 0 && k.sand === 0) {
              const z = orte[k.auslaufAb];
              gl.uniform4f(b.loc.uAus, z[0], z[1], gruppenRadius(k.auslaufAb), k.auslauf);
              bis = GESAMT; j = wege.length - 1;
            }
            if (bis > 0) {
              gl.bindFramebuffer(gl.FRAMEBUFFER, u.fbs[1]);
              for (let i = 0; i <= j; i++) band(u.puf.weg, ab(i), u.wegEnde[i], 1.7, bis, 1, etappe(i), voll);
              band(u.puf.weg, 0, u.wegEnde[j], 1.7, bis, 0, [0, 0, 0, 1], voll);
            }
          }
        }
        attrAus();
        gl.blendEquation(gl.FUNC_ADD);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      }

      // 2) Die Lagen ueber die Karte legen (vormultiplizierte Farben).
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const dk = u.deck;
      gl.useProgram(dk.prog);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, u.bilder[1]);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, u.bilder[0]);
      gl.uniform1i(dk.loc.uBildA, 0); gl.uniform1i(dk.loc.uBildB, 1); gl.uniform2f(dk.loc.uPx, BW, BH);
      gl.uniform3fv(dk.loc.uFS, F.tinte); gl.uniform3fv(dk.loc.uFL, F.leise);
      gl.uniform3fv(dk.loc.uFG, F.schein); gl.uniform3fv(dk.loc.uFH, F.hell);
      gl.uniform3f(dk.loc.uDeck, leise, 0.7 * 0.92, 0.92);
      gl.bindBuffer(gl.ARRAY_BUFFER, u.puf.drei);
      attrSetzen(dk, [['aV', 2]], 8);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      attrAus();

      if (!CFG.bahn) {
        // 3) Sand
        if (k.sand > 0 && u.nSand && u.sandOk) {
          const s = u.sand;
          gl.useProgram(s.prog);
          gl.uniformMatrix4fv(s.loc.uM, false, M);
          gl.uniform2f(s.loc.uPx, BW, BH); gl.uniform1f(s.loc.uPR, GPR); gl.uniform1f(s.loc.uHoch, UEBER_HOCH);
          gl.uniform1f(s.loc.uKopf, GESAMT * (1 - k.sand)); gl.uniform1f(s.loc.uAltN, GESAMT * 0.3);
          gl.uniform1f(s.loc.uWeh, k.weh); gl.uniform3fv(s.loc.uFarbe, F.sand);
          gl.bindBuffer(gl.ARRAY_BUFFER, u.puf.sand);
          attrSetzen(s, [['aP', 3], ['aZ', 4], ['aZ2', 2]], 36);
          gl.drawArrays(gl.POINTS, 0, u.nSand);
          attrAus();
        }
        // 4) Orte: schlichte Punkte, der aktuelle mit Schein und feinem Ring.
        const q = new Float32Array(orte.length * 30);
        const E = [[-1, -1], [1, -1], [-1, 1], [1, -1], [1, 1], [-1, 1]];
        let n = 0;
        orte.forEach(function (o, i) {
          if (glieder(i)) return;
          const s = geraet(cam.M, o);
          if (!s) return;
          const h = ortHell(k, i);
          for (let j = 0; j < 6; j++) { q.set([s[0], s[1], E[j][0], E[j][1], h], n * 5); n++; }
        });
        if (n) {
          const oe = u.ort;
          gl.useProgram(oe.prog);
          gl.uniform2f(oe.loc.uPx, BW, BH); gl.uniform1f(oe.loc.uPR, GPR);
          gl.uniform3fv(oe.loc.uOrt, F.ort); gl.uniform3fv(oe.loc.uRing, F.ring); gl.uniform3fv(oe.loc.uPunkt, F.punkt);
          gl.bindBuffer(gl.ARRAY_BUFFER, u.puf.ort);
          gl.bufferData(gl.ARRAY_BUFFER, q.subarray(0, n * 5), gl.DYNAMIC_DRAW);
          attrSetzen(oe, [['aM', 2], ['aE', 2], ['aH', 1]], 20);
          gl.drawArrays(gl.TRIANGLES, 0, n);
          attrAus();
        }
      }

      // Zustand zurueck fuer die Landschaft des naechsten Bildes.
      gl.enableVertexAttribArray(loc.aP);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.clearColor(FERNE[0], FERNE[1], FERNE[2], 1);
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
      gl.useProgram(prog);
    }

    /* ---- 2D: Route, Orte, Sand ---- */
    function projizieren(M, p) {
      const x = p[0], y = p[1], z = p[2] + 0.04;
      const w = M[3] * x + M[7] * y + M[11] * z + M[15];
      if (w <= 0.01) return null;
      return [((M[0] * x + M[4] * y + M[8] * z + M[12]) / w * 0.5 + 0.5) * W,
              (0.5 - (M[1] * x + M[5] * y + M[9] * z + M[13]) / w * 0.5) * H];
    }
    function linie(M, w, bis) {
      ctx2.beginPath();
      let offen = false;
      for (let i = 0; i < w.p.length; i++) {
        let p = w.p[i];
        if (w.L[i] > bis) { p = punkt(w, bis); }
        const s = projizieren(M, p);
        if (!s) { offen = false; continue; }
        if (offen) ctx2.lineTo(s[0], s[1]); else { ctx2.moveTo(s[0], s[1]); offen = true; }
        if (w.L[i] > bis) break;
      }
      ctx2.stroke();
    }
    // Feste Zufallswerte je Korn, damit der Sand beim Scrollen nicht flimmert.
    function zufall(i, s) { const v = Math.sin(i * 127.1 + s * 311.7) * 43758.5453; return v - Math.floor(v); }

    // Laenge/Breite in Kartenkoordinaten (km).
    function geo(lon, lat) {
      const s = Math.sin(lat * Math.PI / 180);
      const y = 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
      return [(lon + 180) / 360 * D.kopf.c - D.kopf.ursprung[0], -y * D.kopf.c - D.kopf.ursprung[1], 0];
    }
    /* ---- Gleis (Track of Time) ----
       Die Strecke wie auf einem alten Streckenplan: ein dunkles Band mit
       Schwellen, an jedem Halt ein Querstrich. Vorne, wo der Zug gerade
       ist, steigt Dampf auf und verweht -- beim Halten nur ein leiser Rest. */
    let halte = null;
    function halteVorbereiten() {
      halte = (D.kopf.bahnhoefe || []).map(function (b) {
        // Richtung des Gleises am Halt: naechster Punkt der Route
        let beste = null;
        wege.forEach(function (w) {
          for (let i = 1; i < w.p.length; i++) {
            const d = Math.hypot(w.p[i][0] - b[0], w.p[i][1] - b[1]);
            if (!beste || d < beste.d) beste = { d: d, w: w, L: w.L[i] };
          }
        });
        if (!beste) return null;
        const a = punkt(beste.w, beste.L - 0.06), c = punkt(beste.w, beste.L + 0.06);
        const dx = c[0] - a[0], dy = c[1] - a[1], l = Math.hypot(dx, dy) || 1;
        const m = punkt(beste.w, beste.L);
        return { p: m, n: [-dy / l, dx / l] };
      }).filter(Boolean);
    }
    function gleis(M, sand) {
      if (!halte) halteVorbereiten();
      const deck = 1 - sand;
      if (deck <= 0) return;
      ctx2.setLineDash([]);
      ctx2.strokeStyle = 'rgba(0, 0, 0,' + (0.5 * deck).toFixed(3) + ')'; ctx2.lineWidth = 3.6;
      wege.forEach(function (w) { linie(M, w, 1e9); });
      ctx2.strokeStyle = 'rgba(' + CFG.tinte + ',' + (0.4 * deck).toFixed(3) + ')'; ctx2.lineWidth = 3;
      ctx2.setLineDash([1.2, 4.5]);                               // Schwellen
      wege.forEach(function (w) { linie(M, w, 1e9); });
      ctx2.setLineDash([]);
      ctx2.strokeStyle = 'rgba(' + CFG.tinte + ',' + (0.3 * deck).toFixed(3) + ')'; ctx2.lineWidth = 0.8;
      wege.forEach(function (w) { linie(M, w, 1e9); });
      // Halte
      ctx2.strokeStyle = 'rgba(' + CFG.tinte + ',' + (0.7 * deck).toFixed(3) + ')'; ctx2.lineWidth = 1.4;
      ctx2.beginPath();
      halte.forEach(function (h) {
        const a = projizieren(M, [h.p[0] + h.n[0] * 0.16, h.p[1] + h.n[1] * 0.16, h.p[2]]);
        const b = projizieren(M, [h.p[0] - h.n[0] * 0.16, h.p[1] - h.n[1] * 0.16, h.p[2]]);
        if (a && b) { ctx2.moveTo(a[0], a[1]); ctx2.lineTo(b[0], b[1]); }
      });
      ctx2.stroke();
    }
    function dampf(k, M, zeitS) {
      if (!k.dampf) return;
      let w = null, L = 0;
      if (k.weg >= 0 && k.wegL < 1e8) { w = wege[k.weg]; L = k.wegL; }
      else if (k.ort > 0) { w = wege[k.ort - 1]; L = w.len; }
      else if (k.ort === 0 && wege.length) { w = wege[0]; L = 0; }
      if (!w) return;
      const N = 16;
      for (let i = 0; i < N; i++) {
        const p = ((zeitS * 0.32 + i / N) % 1 + 1) % 1;           // Alter der Wolke, 0..1
        const q = punkt(w, Math.max(0, L - p * 0.5 * k.dampf));   // bleibt hinter der Lok zurueck
        const s = projizieren(M, q);
        if (!s) continue;
        const x = s[0] + p * 18 + Math.sin(zeitS * 0.9 + i) * 3 * p;
        const y = s[1] - p * 30 - 4;
        const rad = 3 + p * 15;
        const a = 0.2 * Math.pow(1 - p, 1.4) * Math.min(1, p * 6) * k.dampf;
        const g = ctx2.createRadialGradient(x, y, 0, x, y, rad);
        g.addColorStop(0, 'rgba(236, 230, 222,' + a.toFixed(3) + ')');
        g.addColorStop(1, 'rgba(236, 230, 222, 0)');
        ctx2.fillStyle = g;
        ctx2.beginPath(); ctx2.arc(x, y, rad, 0, 2 * Math.PI); ctx2.fill();
      }
    }

    /* Die Leinwand ueber der Karte. Zeichnet die Grafikkarte die Linien,
       stehen hier nur noch die Ortsnamen -- und die werden nur neu
       geschrieben, wenn sich an ihnen etwas geaendert hat. */
    let schildSchluessel = '';
    function linien(k, cam, zeitS) {
      const M = cam.M;
      const route2d = !ueber || CFG.bahn, sand2d = route2d || !ueber.sandOk;
      if (!route2d && !sand2d) {
        const sl = M.join(',') + '|' + k.namen + '|' + k.sicht + '|' + k.ort + '|' + folge.length + '|' + ueberOrt;
        if (sl === schildSchluessel) return;
        schildSchluessel = sl;
      } else schildSchluessel = '';
      ctx2.setTransform(PR, 0, 0, PR, 0, 0);
      ctx2.clearRect(0, 0, W, H);
      ctx2.lineCap = 'round'; ctx2.lineJoin = 'round';
      /* Route. Solange sie nicht zuruecklaeuft: ganz kaum sichtbar, der
         gefahrene Teil hell mit leichtem Schein. Am Ende laeuft die helle
         Linie vom letzten Ort her zurueck zum ersten; was sie hinter sich
         laesst, zerfaellt in einzelne Koerner, die etwas verwehen und
         verblassen. Stehen bleibt eine sandige Spur der Reise. */
      const kopf = GESAMT * (1 - k.sand);                // bis hier noch Linie
      if (route2d) {
        if (CFG.bahn) gleis(M, k.sand);
        else {
          // In der Uebersicht deutlicher, damit man den Reiseweg auf einen Blick sieht.
          ctx2.strokeStyle = 'rgba(' + CFG.route.leise + ',' + ((0.26 + 0.34 * k.namen) * (1 - k.sand)).toFixed(3) + ')';
          ctx2.lineWidth = 1 + 0.4 * k.namen;
          if (k.sand < 1) wege.forEach(function (w) { linie(M, w, 1e9); });
        }
        ctx2.strokeStyle = 'rgba(' + CFG.route.hell + ', 0.92)'; ctx2.lineWidth = 1.7;
        ctx2.shadowColor = 'rgba(' + CFG.route.schein + ', 0.7)'; ctx2.shadowBlur = 9;
        for (let i = 0; i <= k.weg && i < wege.length; i++) {
          const bis = Math.min(i < k.weg ? 1e9 : k.wegL, kopf - wegAb[i]);
          if (bis > 0) linie(M, wege[i], bis);
        }
        ctx2.shadowBlur = 0;
        if (CFG.bahn && !k.sand) dampf(k, M, zeitS || 0);
      }

      if (sand2d && k.sand > 0) {
        let i = 0;
        wege.forEach(function (w, j) {
          for (let l = 0; l < w.len; l += (CFG.sandSchritt || 0.5), i++) {
            const lg = wegAb[j] + l;
            if (lg < kopf) continue;
            // Alter: wie lange die Linie hier schon weg ist, 0 bis 1.
            const alt = Math.min(1, (lg - kopf) / (GESAMT * 0.3) + 0.15 * k.weh);
            if (zufall(i, 1) < 0.1 + 0.3 * alt) continue;
            const s = projizieren(M, punkt(w, l));
            if (!s) continue;
            const weit = 0.3 + 2.2 * alt + 1.2 * k.weh;
            const a = 0.85 - 0.3 * alt;
            ctx2.fillStyle = 'rgba(' + CFG.route.sand + ',' + a.toFixed(3) + ')';
            ctx2.fillRect(s[0] + (zufall(i, 2) - 0.5) * 2 * weit, s[1] + (zufall(i, 4) - 0.5) * 2 * weit,
                          0.9 + zufall(i, 3) * 0.9, 0.9 + zufall(i, 5) * 0.9);
          }
        });
      }

      // Orte: schlichte Punkte; der aktuelle mit Schein und feinem Ring.
      if (route2d) orte.forEach(function (o, i) {
        if (glieder(i)) return;
        const s = projizieren(M, o);
        if (!s) return;
        const h = ortHell(k, i);
        if (h > 0.01) {
          const g = ctx2.createRadialGradient(s[0], s[1], 0, s[0], s[1], 26);
          g.addColorStop(0, 'rgba(' + CFG.route.ort + ',' + (0.38 * h).toFixed(3) + ')');
          g.addColorStop(1, 'rgba(' + CFG.route.ort + ', 0)');
          ctx2.fillStyle = g;
          ctx2.beginPath(); ctx2.arc(s[0], s[1], 26, 0, 2 * Math.PI); ctx2.fill();
          ctx2.strokeStyle = 'rgba(' + CFG.route.ring + ',' + (0.5 * h).toFixed(3) + ')';
          ctx2.lineWidth = 1;
          ctx2.beginPath(); ctx2.arc(s[0], s[1], 4 + 5 * h, 0, 2 * Math.PI); ctx2.stroke();
        }
        ctx2.fillStyle = 'rgba(' + CFG.route.punkt + ',' + (0.55 + 0.45 * h).toFixed(3) + ')';
        ctx2.beginPath(); ctx2.arc(s[0], s[1], 2 + 1.2 * h, 0, 2 * Math.PI); ctx2.fill();
      });
      /* Ortsnamen: in der Uebersicht alle, an einem Halt der eigene --
         damit man weiss, wo man ist. In der Schrift der Versallabels. */
      ctx2.font = '11px "Libre Caslon Display", Georgia, serif';
      ctx2.textBaseline = 'middle';
      if ('letterSpacing' in ctx2) ctx2.letterSpacing = '2px';
      // Rechts vom Punkt; stoesst der Name an einen anderen, an den Punkt
      // eines anderen Orts oder an den Bildrand, weicht er nach links, oben
      // oder unten aus (mit etwas Luft, sonst liefen zwei Namen ineinander
      // oder stuenden so dicht uebereinander, dass sie wie ein Block wirken).
      const belegt = [], punkte = orte.map(function (o) { return projizieren(M, o); });
      /* Knoepfe, Kompass und Datum liegen ueber der Karte: auch dort keine
         Namen (am Handy stand "Sylt" sonst unter "Karte ueberspringen").
         Einmal je Groesse gemessen. */
      if (!sperren) {
        const r0 = halt.getBoundingClientRect();
        sperren = Array.from(halt.querySelectorAll('.karte-weiter, .karte-schritt, .karte-kompass, .karte-zeit')).map(function (el) {
          const r = el.getBoundingClientRect();
          return [r.left - r0.left - 4, r.top - r0.top - 4, r.right - r0.left + 4, r.bottom - r0.top + 4];
        }).filter(function (q) { return q[2] - q[0] > 8 && q[3] - q[1] > 8; });
      }
      let beschriftet = route2d || sand2d;
      schilder = [];
      /* Unter dem Mauszeiger: ein feiner Ring um die Station, ihr Name
         steht hell -- ohne Knopf, im Stil der Karte. */
      if (ueberOrt >= 0) {
        const s = projizieren(M, orte[ueberOrt]);
        if (s) {
          ctx2.strokeStyle = 'rgba(' + CFG.route.ring + ', 0.9)';
          ctx2.lineWidth = 1.2;
          ctx2.beginPath(); ctx2.arc(s[0], s[1], 8, 0, 2 * Math.PI); ctx2.stroke();
          beschriftet = true;
        }
      }
      orte.forEach(function (o, i) {
        const a = Math.max(k.namen, i === k.ort || imGebiet(k, i) ? k.sicht : 0, i === ueberOrt ? 1 : 0);
        if (a < 0.02 || !CFG.namen || !CFG.namen[i]) return;
        const s = projizieren(M, o);
        if (!s) return;
        const txt = CFG.namen[i].toUpperCase();
        const b = ctx2.measureText(txt).width, h = 14;
        const lagen = [[s[0] + 10, s[1]], [s[0] - 10 - b, s[1]], [s[0] - b / 2, s[1] - 14], [s[0] - b / 2, s[1] + 14],
                       [s[0] + 8, s[1] - 13], [s[0] + 8, s[1] + 13], [s[0] - 8 - b, s[1] - 13], [s[0] - 8 - b, s[1] + 13]];
        // Liegen Orte so dicht, dass kein Platz frei ist, faellt der Name in
        // der Uebersicht weg (am Halt steht der eigene Name immer).
        // Rechts steht auf breiten Schirmen die Bildtafel: der Name des
        // aktuellen Orts weicht dann nach links aus.
        if (i === k.ort && k.sicht > 0.02 && folge.length && W > H) lagen.unshift(lagen.splice(1, 1)[0]);
        let wahl = i === k.ort && k.sicht > 0.02 ? lagen[0] : null;
        for (let j = 0; j < lagen.length; j++) {
          const x = lagen[j][0], y = lagen[j][1];
          const frei = x > 6 && x + b < W - 6 && belegt.every(function (q) {
            return x + b + 8 < q[0] || x > q[0] + q[2] + 8 || y + h / 2 + 4 < q[1] - h / 2 || y - h / 2 - 4 > q[1] + h / 2;
          }) && punkte.every(function (p, n) {
            return n === i || !p || p[0] < x - 5 || p[0] > x + b + 5 || Math.abs(p[1] - y) > h / 2 + 4;
          }) && sperren.every(function (q) {
            return x + b < q[0] || x > q[2] || y + h / 2 < q[1] || y - h / 2 > q[3];
          });
          if (frei) { wahl = lagen[j]; break; }
        }
        if (!wahl) return;
        belegt.push([wahl[0], wahl[1], b]);
        schilder.push([i, wahl[0], wahl[1], b]);
        ctx2.lineWidth = 3; ctx2.strokeStyle = 'rgba(0, 0, 0,' + (0.55 * a).toFixed(3) + ')';
        ctx2.strokeText(txt, wahl[0], wahl[1]);
        ctx2.fillStyle = 'rgba(' + CFG.route.punkt + ',' + (0.9 * a).toFixed(3) + ')';
        ctx2.fillText(txt, wahl[0], wahl[1]);
        beschriftet = true;
      });
      if ('letterSpacing' in ctx2) ctx2.letterSpacing = '0px';
      /* Zeichnet die Grafikkarte die Linien, stehen auf dieser Leinwand nur
         noch die Ortsnamen -- und unterwegs zwischen zwei Halten gar nichts.
         Eine leere Leinwand legt der Browser trotzdem in jedem Bild ueber
         den ganzen Schirm; ausgeblendet faellt dieser Schritt weg. */
      const sicht = beschriftet ? '' : 'hidden';
      if (linc.style.visibility !== sicht) linc.style.visibility = sicht;
    }

    /* Die Bilder der Station, an der die Kamera steht -- alle zugleich,
       je zwei nebeneinander (Zeilen im Blocksatz: jede Zeile fuellt die
       Breite, jedes Bild behaelt sein Format). Ohne Eintrag bleiben die
       Platzhalter "Bild folgt".
       Videos beginnen von vorn, sobald die Station erscheint, laufen in
       voller Laenge und dann in Schleife, und halten an, sobald sie
       verschwindet. "ton: true": mit Ton (blendet mit dem Bild ein und
       aus; erlaubt der Browser Ton ohne Klick nicht, stumm mit Knopf).
       "ton: 'einmal'": stumm, der Knopf spielt es einmal ganz mit Ton ab,
       danach laeuft es stumm weiter. */
    const halter = wurzel.querySelector('.karte-bilder');
    const tafel = document.createElement('div');
    tafel.className = 'karte-tafel';
    halter.appendChild(tafel);
    /* Kompassnadel statt Gradnetz: zeigt nach Norden, dreht sich mit der
       Kamera und neigt sich mit ihr. Nur angedeutet -- eine schmale Nadel,
       ein feiner Ring, ein kleines N in der Schrift der Ortsnamen. */
    const kompass = document.createElement('div');
    kompass.className = 'karte-kompass';
    kompass.setAttribute('aria-hidden', 'true');
    kompass.innerHTML = '<svg viewBox="-24 -24 48 48"><g>' +
      '<circle r="15.5" fill="none" stroke="currentColor" stroke-opacity="0.2" stroke-width="0.6"/>' +
      '<path d="M15.5 0h2.6M-15.5 0h-2.6M0 15.5v2.6" stroke="currentColor" stroke-opacity="0.32" stroke-width="0.6"/>' +
      '<path d="M0-13.5L2 0H-2Z" fill="currentColor" fill-opacity="0.82"/>' +
      '<path d="M0 13.5L2 0H-2Z" fill="none" stroke="currentColor" stroke-opacity="0.38" stroke-width="0.55" stroke-linejoin="round"/>' +
      '<text y="-18.6" text-anchor="middle" fill="currentColor" fill-opacity="0.75">N</text>' +
      '</g></svg>';
    halt.appendChild(kompass);
    const kompassNadel = kompass.querySelector('g');
    let kompassStand = '';
    function kompassSetzen(k) {
      const d = (-k.bearing).toFixed(1), n = (k.pitch * 0.8).toFixed(1);
      if (d + n === kompassStand) return;
      kompassStand = d + n;
      kompassNadel.setAttribute('transform', 'rotate(' + d + ')');
      kompass.style.transform = 'perspective(260px) rotateX(' + n + 'deg)';
    }
    let medienOrt = -2, folge = [], tonGewollt = true, tafelText = null;
    function tonKnopfSetzen(f) {
      if (!f.knopf) return;
      const an = !f.video.muted;
      f.knopf.textContent = an ? 'Ton aus' : 'Ton an';
      f.knopf.setAttribute('aria-pressed', an ? 'true' : 'false');
    }
    function versuche(v) { const p = v.play(); if (p && p.catch) p.catch(function () {}); }
    function setzeMedien(ort) {
      if (ort === medienOrt) return;
      medienOrt = ort;
      folge.forEach(function (f) { if (f.video) f.video.pause(); });
      tafel.textContent = '';
      folge = []; tafelText = null;
      const liste = (CFG.medien && CFG.medien[ort]) || null;
      bilder.forEach(function (b) { b.style.display = liste ? 'none' : ''; });
      halter.setAttribute('aria-hidden', liste ? 'false' : 'true');
      if (!liste) return;
      // Der Text der Station steht ueber den Bildern.
      const text = CFG.texte && CFG.texte[ort];
      if (text) {
        tafelText = document.createElement('p');
        tafelText.className = 'karte-text';
        tafelText.textContent = text;
        tafel.appendChild(tafelText);
      }
      tafel.classList.toggle('mit-text', !!text);
      liste.forEach(function (m) {
        const b = document.createElement('div');
        b.className = 'karte-bild hat-medium';
        const f = { el: b, video: null, ton: m.ton || false, lief: false, einmal: false,
                    format: formatVon(m) };
        if (m.video) {
          const v = document.createElement('video');
          v.muted = true; v.loop = true; v.playsInline = true;
          v.setAttribute('playsinline', '');
          v.preload = 'metadata';
          if (m.poster) v.poster = m.poster;
          v.src = m.video;
          b.appendChild(v);
          f.video = v;
          if (m.ton) {
            const k = document.createElement('button');
            k.type = 'button'; k.className = 'karte-ton';
            k.addEventListener('click', function () {
              if (f.ton === 'einmal') {
                if (v.muted) {
                  // Einmal ganz mit Ton, von vorn
                  f.einmal = true; v.loop = false; v.muted = false; v.volume = 1;
                  try { v.currentTime = 0; } catch (e) {}
                } else {
                  f.einmal = false; v.loop = true; v.muted = true;
                }
              } else {
                tonGewollt = v.muted;
                v.muted = !v.muted;
                if (!v.muted) v.volume = 1;
              }
              if (v.paused) versuche(v);
              tonKnopfSetzen(f);
            });
            if (m.ton === 'einmal') {
              v.addEventListener('ended', function () {
                // Durchlauf mit Ton vorbei: stumm weiter in Schleife
                f.einmal = false; v.muted = true; v.loop = true;
                try { v.currentTime = 0; } catch (e) {}
                versuche(v);
                tonKnopfSetzen(f);
              });
            }
            b.appendChild(k);
            f.knopf = k;
            tonKnopfSetzen(f);
          }
        } else {
          /* Nicht decoding = 'async': Chrome zeichnete die Tafel dann
             teilweise, bevor ein Bild entpackt war, und holte es nicht nach
             -- die Filmbilder bei Auchindrain blieben schwarze Felder, bis
             sich irgendetwas an der Tafel aenderte. Die Bilder sind
             vorgeladen und klein, das Entpacken dauert Millisekunden. */
          const el = document.createElement('img');
          el.alt = '';
          if (m.srcset) { el.srcset = m.srcset; el.sizes = TAFEL_SIZES; }
          el.src = m.bild;
          b.appendChild(el);
        }
        tafel.appendChild(b);
        folge.push(f);
      });
      tafelSetzen();
      // Waehrend man hier steht, schon die Nachbarn laden.
      clearTimeout(vorTimer);
      vorTimer = setTimeout(function () { vorladen(ort + 1); vorladen(ort - 1); }, 700);
    }
    /* Die Bilder einer Station vorab laden, damit sie beim Ankommen schon
       da sind -- sonst ging das Laden erst mit dem Einblenden los, und bei
       fuenf Bildern je Station tauchten sie einzeln nacheinander auf.
       Gleiche srcset und sizes wie in der Tafel: der Browser waehlt dieselbe
       Datei und nimmt sie dann aus dem Speicher. Mit Datensparen nicht. */
    const TAFEL_SIZES = '(min-width: 900px) 20vw, (min-aspect-ratio: 11/10) 30vw, 46vw';
    const vorgeladen = {}, vorBilder = [];
    let vorTimer = 0;
    function vorladen(ort) {
      const liste = CFG.medien && CFG.medien[ort];
      if (!liste || vorgeladen[ort] || reducedMotion) return;
      const c = navigator.connection;
      if (c && c.saveData) return;
      vorgeladen[ort] = true;
      liste.forEach(function (m) {
        const src = m.video ? m.poster : m.bild;
        if (!src) return;
        const i = new Image();
        i.decoding = 'async';
        if (m.srcset) { i.sizes = TAFEL_SIZES; i.srcset = m.srcset; }
        i.src = src;
        vorBilder.push(i);
      });
    }
    /* Je zwei Bilder in einer Zeile, gleich hoch, zusammen so breit wie die
       Tafel. Wird es insgesamt zu hoch, schrumpft alles gleichmaessig. */
    function formatVon(m) {
      if (m.hoch && m.video) return 9 / 16;
      const p = (m.verhaeltnis || '4 / 3').split('/');
      return +p[0] / +p[1];
    }
    function tafelSetzen() {
      if (!folge.length) return;
      const m = tafelMessen(tafel, folge, tafelText);
      tafelUnten = m.unten; freiUnten = m.frei; tafelLinks = m.links;
      if (medienOrt >= 0) masse[medienOrt] = m;
    }
    /* Masse einer Station, ohne ihre Bilder zu laden: eine unsichtbare
       zweite Tafel mit ihrem Text und leeren Feldern im Format der Bilder.
       So weiss die Kamera schon beim Abflug, wo der Ort am Ziel steht. */
    let probe = null;
    function vermessen(i) {
      const liste = CFG.medien && CFG.medien[i];
      if (!liste || !liste.length || !halter.clientWidth) return null;
      if (!probe) {
        probe = document.createElement('div');
        probe.className = 'karte-tafel';
        probe.style.visibility = 'hidden';
        probe.setAttribute('aria-hidden', 'true');
        halter.appendChild(probe);
      }
      probe.textContent = '';
      const text = CFG.texte && CFG.texte[i];
      probe.classList.toggle('mit-text', !!text);
      let tx = null;
      if (text) {
        tx = document.createElement('p');
        tx.className = 'karte-text';
        tx.textContent = text;
        probe.appendChild(tx);
      }
      const fo = liste.map(function (m) { return { el: document.createElement('div'), format: formatVon(m) }; });
      masse[i] = tafelMessen(probe, fo, tx);
      probe.textContent = '';
      return masse[i];
    }
    function tafelMessen(tafel, folge, tafelText) {
      const B = tafel.clientWidth || 300, L = 10;
      const quer = W > H * 1.1;
      /* Im Hochformat stehen Text und Bilder oben; mit Text darf die Tafel
         hoeher werden, die Kamera rueckt den Ort dafuer nach unten. */
      let hoechstens = (H || window.innerHeight) * (quer ? 0.62 : (tafelText ? 0.52 : 0.33));
      /* Nie bis in Zeitleiste, Knoepfe und Datum hinein: auf flachen
         Schirmen (Handy quer, kleine Laptops) reichte die Pauschale nicht. */
      let oben = 0;
      for (let el = tafel; el && el !== halt; el = el.offsetParent) oben += el.offsetTop;
      const unten = Math.min(zeit.offsetTop, knopfVor.offsetTop) - 16;
      if (unten > oben) hoechstens = Math.min(hoechstens, Math.max(70, unten - oben));
      /* Reicht die Hoehe nicht fuer Text und Bilder (Handy quer im Browser,
         rund 300 px), wird der Text knapper gefasst und laesst sich in sich
         scrollen -- er bleibt vollstaendig, und nichts legt sich ueber
         Zeitleiste und Knoepfe. */
      const gesamtH = hoechstens;
      function textSetzen(platz) {
        if (!tafelText) return 0;
        tafelText.style.maxHeight = '';
        tafelText.classList.remove('eng');
        if (tafelText.offsetHeight > platz) {
          tafelText.style.maxHeight = Math.max(44, platz) + 'px';
          tafelText.classList.add('eng');
        }
        return tafelText.offsetHeight + 14;
      }
      /* "zeile": wie breit eine Zeile hoechstens wird, als Summe der
         Seitenverhaeltnisse ihrer Bilder. So passen drei Handyfotos oder
         Foto, Hochkant-Video und Filmbild nebeneinander, zwei breite
         Filmbilder aber nur zu zweit. Ohne Angabe: je zwei. */
      function packen(grenze) {
        const zeilen = [];
        folge.forEach(function (f) {
          const z = zeilen[zeilen.length - 1];
          const summe = z ? z.reduce(function (s, g) { return s + g.format; }, 0) : 0;
          /* Kein Bild schmaler als 80 px: am Handy war das Hochkant-Video
             bei Neist Point neben zwei Fotos sonst kaum 50 px breit. */
          const schmal = z && Math.min(f.format, Math.min.apply(null, z.map(function (g) { return g.format; })))
                         * (B - L * z.length) / (summe + f.format) < 80;
          if (z && !schmal && (grenze ? summe + f.format <= grenze : z.length < 2)) z.push(f); else zeilen.push([f]);
        });
        /* Ausgleichen: vier kleine Bilder ueber einem einzelnen grossen sahen
           am iPad quer schief aus. Hat die vorletzte Reihe zwei Bilder mehr
           als die letzte, rueckt ihr letztes nach unten, wenn es dort passt. */
        for (let zi = zeilen.length - 1; zi > 0; zi--) {
          const a = zeilen[zi - 1], z = zeilen[zi];
          while (a.length >= z.length + 2) {
            const f = a[a.length - 1], neu = [f].concat(z);
            const summe = neu.reduce(function (s, g) { return s + g.format; }, 0);
            const kleinst = Math.min.apply(null, neu.map(function (g) { return g.format; }));
            if (grenze && summe > grenze || kleinst * (B - L * (neu.length - 1)) / summe < 80) break;
            a.pop(); z.unshift(f);
          }
        }
        let hs = zeilen.map(function (z) {
          const summe = z.reduce(function (s, f) { return s + f.format; }, 0);
          const h = (B - L * (z.length - 1)) / summe;
          return z.length === 1 ? Math.min(h, B * 0.42) : h;
        });
        const gesamt = hs.reduce(function (s, h) { return s + h; }, 0) + L * (zeilen.length - 1);
        const k = Math.min(1, hoechstens / gesamt);
        hs = hs.map(function (h) { return h * k; });
        // Bildflaeche insgesamt: daran wird gemessen, welche Anordnung besser ist.
        const flaeche = zeilen.reduce(function (s, z, zi) {
          return s + z.reduce(function (t, f) { return t + f.format * hs[zi] * hs[zi]; }, 0);
        }, 0);
        return { zeilen: zeilen, hs: hs, flaeche: flaeche };
      }
      // schmalstes Bild nach dem Einpassen in die Hoehe
      function schmalstes(l) {
        return Math.min.apply(null, l.zeilen.map(function (z, zi) {
          return Math.min.apply(null, z.map(function (f) { return f.format * l.hs[zi]; }));
        }));
      }
      function anordnen() {
        let l = packen(CFG.zeile || 0);
        /* Auf sehr flachen Schirmen schrumpfen mehrere Reihen zu Briefmarken;
           dann ist eine einzige Reihe groesser. Genommen wird, was die Bilder
           groesser zeigt (nur bei Karten mit "zeile") -- aber zuerst die
           Anordnung, in der kein Bild unter 80 px schmal wird. */
        if (CFG.zeile && l.zeilen.length > 1) {
          const eine = packen(1e9), a = schmalstes(l) >= 80, b = schmalstes(eine) >= 80;
          if (b && !a || a === b && eine.flaeche > l.flaeche) l = eine;
        }
        return l;
      }
      /* Die 80 px gelten auch nach dem Einpassen in die Hoehe: mit langem
         Text (Neist Point am kleinen Handy) schrumpften die Bilder danach
         auf 60 px. Dann bekommt der Text schrittweise weniger Hoehe und
         rollt in sich, bis die Bilder passen -- hoechstens bis auf 40 % (quer,
         wo die Hoehe ohnehin knapp ist: bis auf drei Zeilen). */
      let platz = gesamtH - 56 - 14, textH, lage;
      for (let n = 0; ; n++) {
        textH = textSetzen(platz);
        hoechstens = Math.max(tafelText ? 40 : 60, gesamtH - textH);
        lage = anordnen();
        const enger = Math.max(quer ? 56 : gesamtH * 0.4, Math.min(platz, textH - 14) * 0.85);
        if (!tafelText || n >= 10 || schmalstes(lage) >= 80 || enger >= platz - 1) break;
        platz = enger;
      }
      const zeilen = lage.zeilen, hs = lage.hs;
      let y = textH;
      zeilen.forEach(function (z, zi) {
        const breite = z.reduce(function (s, f) { return s + f.format * hs[zi]; }, 0) + L * (z.length - 1);
        let x = (B - breite) / 2;
        z.forEach(function (f) {
          const w = f.format * hs[zi];
          f.el.style.left = x.toFixed(1) + 'px'; f.el.style.top = y.toFixed(1) + 'px';
          f.el.style.width = w.toFixed(1) + 'px'; f.el.style.height = hs[zi].toFixed(1) + 'px';
          f.el.classList.toggle('knapp', w < 110);
          f.el.classList.toggle('winzig', w < 70);
          x += w + L;
        });
        y += hs[zi] + L;
      });
      tafel.style.height = (y - L).toFixed(1) + 'px';
      // Mit Text ist die Tafel auf dem Handy quer breiter: neu messen.
      let links = 0;
      if (quer) for (let el = tafel; el && el !== halt; el = el.offsetParent) links += el.offsetLeft;
      return { links: links, unten: quer ? 0 : oben + y - L, frei: unten };
    }
    function spiele(f, an, staerke) {
      const v = f.video;
      if (!an) {
        if (!v.paused) v.pause();
        if (f.lief && f.ton === 'einmal') { f.einmal = false; v.muted = true; v.loop = true; tonKnopfSetzen(f); }
        f.lief = false;
        return;
      }
      if (f.ton === true && !v.muted) { try { v.volume = Math.max(0, Math.min(1, staerke)); } catch (e) {} }
      if (f.lief) return;
      f.lief = true;
      try { v.currentTime = 0; } catch (e) {}
      if (reducedMotion) return;
      if (f.ton === true) {
        v.muted = !tonGewollt;
        if (!v.muted) { try { v.volume = Math.max(0, Math.min(1, staerke)); } catch (e) {} }
      }
      tonKnopfSetzen(f);
      const p = v.play();
      if (p && p.catch) p.catch(function (e) {
        // Ton ohne vorherigen Klick verweigert: stumm abspielen. (Andere
        // Fehler, etwa ein Anhalten mitten im Starten, aendern nichts.)
        if (e && e.name === 'NotAllowedError' && !v.muted) { v.muted = true; tonKnopfSetzen(f); versuche(v); }
      });
    }
    function medienAnhalten() {
      folge.forEach(function (f) { if (f.video) spiele(f, false, 0); });
    }
    function medienZeigen(k) {
      if (k.sicht > 0.01 && k.ort >= 0) setzeMedien(k.ort);
      if (!folge.length) {
        tafel.style.opacity = '0';
        tafelSicht = 0;
        bilder.forEach(function (b, j) {
          const s = Math.max(0, Math.min(1, k.sicht * 1.15 - j * 0.15));
          b.style.opacity = s.toFixed(3);
          b.style.transform = 'translateY(' + ((1 - s) * 14).toFixed(1) + 'px) scale(' + (0.985 + 0.015 * s).toFixed(4) + ')';
        });
        return;
      }
      // Die ganze Tafel blendet als Einheit ein und aus -- sonst schiene
      // bei gestaffeltem Einblenden die Karte durch einzelne Bilder.
      const s = Math.max(0, Math.min(1, k.sicht * 1.25));
      tafel.style.opacity = s.toFixed(3);
      tafelSicht = s;
      tafel.style.visibility = s < 0.004 ? 'hidden' : '';
      tafel.style.transform = 'translateY(' + ((1 - s) * 14).toFixed(1) + 'px)';
      folge.forEach(function (f) { if (f.video) spiele(f, s > 0.05, s); });
    }

    let bereit = false;
    function zeichne(u, zeitS, jetzt) {
      if (!bereit) return;
      if (jetzt === undefined) jetzt = performance.now();
      if (zeitS === undefined) zeitS = reducedMotion ? 0 : (performance.now() / 1000) % 100000;
      let k = sprung ? sprungZustand(jetzt) : zustand(u);
      if (dreh && !sprung) k.bearing += dreh;
      /* Die Bilder der Station, auf die es zugeht, schon setzen, solange
         keine Tafel zu sehen ist: dann kennt die Kamera deren Masse schon
         im Anflug und kommt gleich richtig an. */
      if (k.kommt >= 0 && k.kommt !== medienOrt && tafelSicht < 0.01 && k.sicht <= 0.01 &&
          CFG.medien && CFG.medien[k.kommt]) {
        setzeMedien(k.kommt);
        k = sprung ? sprungZustand(jetzt) : zustand(u);
        if (dreh && !sprung) k.bearing += dreh;
      }
      zeigeTag(k.tag);
      medienZeigen(k);
      const cam = kamera(k);
      letzteK = k; letzteM = cam.M;
      if (wurzel.kartenProtokoll) wurzel.kartenProtokoll.push({ t: jetzt, k: { x: k.x, y: k.y, dist: k.dist, pitch: k.pitch, bearing: k.bearing }, M: cam.M.slice(), sprung: !!sprung, ort: k.ort });
      kompassSetzen(k);
      landschaft(k, cam, zeitS);
      linien(k, cam, zeitS);
    }

    /* ---- Direkt zu einer Station ----
       Ein Klick (ein Tippen) auf eine Station fliegt ohne Umweg dorthin:
       vom Bild, das gerade steht, auf derselben Bahn wie zur naechsten
       Station, in der Zeit einer gewoehnlichen Fahrt -- bei weitem Weg
       fliegt die Kamera eben schneller. Die Bilder des Ausgangsorts
       blenden aus, unterwegs erscheint nichts; erst am Ziel kommen dessen
       Bilder und Text, wie bei jeder Ankunft. Das Datum springt sofort. */
    let sprung = null, letzteK = null, letzteM = null;
    let dreh = 0, drehAn = 0;             // Dauerdrehung am Ort, siehe drehen()
    // Fuer Tests der Kamerabahn: Orte, Groesse, Namen (kartenProtokoll = [] sammelt jedes Bild).
    wurzel.kartenInfo = function () { return { orte: orte, W: W, H: H, namen: CFG.namen || [], M: letzteM ? Array.from(letzteM) : null, ort: letzteK ? letzteK.ort : -1 }; };
    function sprungZustand(jetzt) {
      const s = sprung, f = Math.min(1, (jetzt - s.t0) / 1000 / s.T);
      const a = s.von, aus = 1 - stufe(0, 0.25, f);
      const nach = s.ziel(), e = losUndAus(f);
      const k = { namen: a.namen * aus, dampf: 0, tag: s.tag, sicht: a.sicht * aus, ort: a.ort, kommt: s.ort,
                  weg: s.ort - 1, wegL: 1e9, sand: a.sand * aus, weh: a.weh * aus, alleHell: a.alleHell * aus,
                  auslauf: mix(a.auslauf || 0, s.zAus, stufe(0, 1, f)), auslaufAb: a.auslauf ? a.auslaufAb : s.zAb };
      /* Sofort los, ruhig ankommen. Der Versatz zur Tafel geht vom alten
         zum neuen ueber -- der neue erst spaet, seine Masse stehen erst fest,
         wenn die alte Tafel ausgeblendet ist. */
      const vB = versatzPx({ vf: 1, vA: s.ort, vB: s.ort, vt: 0 }), w = stufe5(0.45, 1, e);
      k.vPx = [mix(s.vA[0], vB[0], w), mix(s.vA[1], vB[1], w)];
      fliegen(k, a, nach, flugBauen([a.x, a.y], [nach.x, nach.y], a.dist * BREITE, nach.dist * BREITE), f, a.bearing, nach.bearing, e);
      // Gedreht wird erst beim Sinken ueber dem Ziel: dreht sich das Bild
      // unterwegs, aendert sich auf dem Schirm die Richtung des Flugs.
      k.bearing = winkelMix(a.bearing, nach.bearing, stufe5(0.55, 1, f));
      return k;
    }
    /* Verlauf des Direktflugs: Geschwindigkeit (1 - e^(-f/tau)) * (1 - f)^2,
       aufintegriert. Faehrt sofort los, aber in den ersten ~150 ms weich an
       (vorher sprang die Geschwindigkeit im ersten Bild von null auf voll),
       und kommt langsam an. */
    function losUndAus(f) {
      const tau = 0.05;
      function B(x) {
        const F = function (y) { return -tau * Math.exp(-y / tau) * ((1 - y) * (1 - y) - 2 * tau * (1 - y) + 2 * tau * tau); };
        return (1 - Math.pow(1 - x, 3)) / 3 - (F(x) - F(0));
      }
      return B(f) / B(1);
    }
    function sprungDauer() {
      // so lange wie eine gewoehnliche Fahrt von Station zu Station (Median)
      const t = [];
      for (let i = 1; i < HALTE.length - 2; i++) t.push(fahrtBauen(HALTE[i], HALTE[i + 1]).T);
      t.sort(function (a, b) { return a - b; });
      return t.length ? t[t.length >> 1] : 3;
    }
    function springeZu(ort) {
      if (!bereit || !letzteK) return;
      const j = ort + 1, ph = phasen.find(function (p) { return p.art === 'halt' && p.ort === ort; });
      if (!ph || j >= HALTE.length) return;
      if (!fahrt && !sprung && Math.abs(stand - HALTE[j]) < 0.002) return;   // schon da
      if (reducedMotion) { springeSofort(HALTE[j]); return; }
      const a = letzteK;
      dreh = 0; drehAn = 0;                 // steckt schon in a.bearing
      // Ziel: wie der Halt beginnt (Sammelstation mit Tafel daneben).
      function zielKam() { const c = kamFuer(ort); return { x: c.x, y: c.y, z: c.z, dist: c.dist, pitch: c.pitch, bearing: c.bearing - 3 }; }
      // Ankunft am Anfang des Halts; dessen erste Haelfte (Bilder blenden ein) faehrt danach normal.
      const rein = (HALTE[j] - ph.ab) / ph.laenge * phasenZeit(ph);
      fahrt = null; tempo = 0;
      const zk = zustand(ph.ab);           // so steht es bei der Landung
      sprung = { zAus: zk.auslauf || 0, zAb: zk.auslaufAb, ziel: zielKam, vA: versatzPx(a), t0: performance.now(), T: Math.max(1.2, sprungDauer() - rein), ort: ort, tag: ph.tagA,
                 ab: ph.ab, u: HALTE[j],
                 von: { x: a.x, y: a.y, z: a.z, dist: a.dist, pitch: a.pitch, bearing: a.bearing,
                        namen: a.namen, sicht: a.sicht, ort: a.ort, sand: a.sand, weh: a.weh, alleHell: a.alleHell,
                        auslauf: a.auslauf, auslaufAb: a.auslaufAb },
               };
      ziel = HALTE[j];
      setzeScroll(ziel);
      vorladen(ort);
      anlaufen();
    }
    // Am Ziel angekommen: den Rest (Bilder blenden ein) faehrt die gewoehnliche Fahrt.
    function sprungLanden() {
      const s = sprung;
      sprung = null;
      stand = s.ab;
      fahrt = fahrtBauen(s.ab, s.u);
      // genau dort weiter, wo der Flug endet: kein Bild Stillstand, kein Sprung
      fahrt.t0 = s.t0 + s.T * 1000;
      ziel = s.u;
    }

    /* Welche Station liegt unter dem Zeiger? Punkt oder Name, auf dem
       Handy mit groesserem Fangbereich. Eine Station in einer
       Sammelstation fuehrt erst zu deren Draufsicht; steht diese schon,
       zur einzelnen Station. */
    let schilder = [], ueberOrt = -1;
    function stationBei(x, y, finger) {
      if (!letzteM || !CFG.namen) return -1;
      const r = linc.getBoundingClientRect();
      x -= r.left; y -= r.top;
      let beste = -1, abst = finger ? 30 : 18;
      orte.forEach(function (o, i) {
        if (!CFG.namen[i]) return;
        const s = projizieren(letzteM, o);
        if (!s || s[0] < 0 || s[1] < 0 || s[0] > W || s[1] > H) return;
        const d = Math.hypot(s[0] - x, s[1] - y);
        if (d < abst) { abst = d; beste = i; }
      });
      if (beste < 0) schilder.forEach(function (q) {
        if (x > q[1] - 4 && x < q[1] + q[3] + 4 && Math.abs(y - q[2]) < (finger ? 14 : 10)) beste = q[0];
      });
      return beste;
    }
    function stationsZiel(i) {
      for (const g in GRUPPEN) {
        const gi = +g;
        if (gi !== i && GRUPPEN[g].indexOf(i) >= 0) {
          // in der Draufsicht oder schon an einer ihrer Stationen
          const drin = letzteK && !sprung && letzteK.sicht > 0.3 &&
                       (letzteK.gruppe === GRUPPEN[g] || GRUPPEN[g].indexOf(letzteK.ort) >= 0);
          return drin ? i : gi;
        }
      }
      return i;
    }
    function klickbar(e) {
      return bereit && (reducedMotion || gepinnt()) && !(e.target.closest &&
        e.target.closest('.karte-tafel, .karte-zeit, .karte-datum, button, a, video'));
    }
    halt.addEventListener('click', function (e) {
      if (!klickbar(e)) return;
      const i = stationBei(e.clientX, e.clientY, e.pointerType === 'touch' || (sindFinger && e.pointerType !== 'mouse'));
      if (i < 0) return;
      // Der Ring bliebe sonst an der Station haengen, waehrend die Kamera wegfliegt.
      ueberOrt = -1; halt.classList.remove('ueber-station');
      springeZu(stationsZiel(i));
    });
    let sindFinger = false;
    halt.addEventListener('pointerdown', function (e) { sindFinger = e.pointerType !== 'mouse'; }, { passive: true });
    halt.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse') return;
      const i = klickbar(e) ? stationBei(e.clientX, e.clientY, false) : -1;
      if (i === ueberOrt) return;
      ueberOrt = i;
      halt.classList.toggle('ueber-station', i >= 0);
      if (!laeuft) zeichne(stand);
    }, { passive: true });
    halt.addEventListener('pointerleave', function () {
      if (ueberOrt < 0) return;
      ueberOrt = -1;
      halt.classList.remove('ueber-station');
      if (!laeuft) zeichne(stand);
    }, { passive: true });

    /* ---- Schritt fuer Schritt ----
       Ein Einrasten am Mausrad (ein Wischen, eine Pfeiltaste) faehrt genau
       zur naechsten Station und kommt dort ganz an -- die Bilder stehen,
       ohne dass man noch ein Stueckchen nachschieben muss. Waehrend der
       Fahrt zaehlt weiteres Drehen nicht, danach erst wieder nach einer
       kurzen Pause am Rad: wildes Kurbeln bringt nur eine Station weiter.
       Schneller geht es ueber die Zeitleiste unten (ziehen oder klicken).
       Solange die Karte zu sehen ist, laeuft die Zeichnung weiter: das
       Wasser bewegt sich. */
    const VMAX = 0.6, BESCHL = 1.0, RAD_PAUSE = 220;   // Einheiten je s, je s^2; ms
    let ziel = 0, stand = 0, tempo = 0, laeuft = false, zuletzt = 0, sichtbar = false;
    let HALTE = [0], fahrt = null, eigenY = -1e9, sperreBis = 0;
    function scrollStrecke() { return lauf.offsetHeight - halt.offsetHeight; }
    function zielAusScroll() {
      const s = scrollStrecke();
      if (s <= 0) return 0;
      const oben = lauf.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
      return Math.max(0, Math.min(1, -oben / s)) * EINHEITEN;
    }
    function halteBauen() {
      HALTE = [0];
      phasen.forEach(function (p) { if (p.art === 'halt') HALTE.push(p.ab + p.laenge * 0.5); });
      HALTE.push(EINHEITEN);
    }
    // Sekunden je Phase: dasselbe ruhige Tempo wie vorher beim Scrollen
    function phasenZeit(p) {
      if (p.art === 'fahrt') return Math.max(p.von < 0 ? 2.6 : 1.8, p.laenge / VMAX);
      if (p.art === 'weit') return 3.2;
      return Math.max(1.0, p.laenge / VMAX);
    }
    function fahrtBauen(a, b) {
      const lo = Math.min(a, b), hi = Math.max(a, b), stuecke = [];
      phasen.forEach(function (p) {
        const x0 = Math.max(lo, p.ab), x1 = Math.min(hi, p.ab + p.laenge);
        if (x1 > x0) stuecke.push([x0, x1, (x1 - x0) / p.laenge * phasenZeit(p)]);
      });
      if (b < a) stuecke.reverse().forEach(function (s) { const t = s[0]; s[0] = s[1]; s[1] = t; });
      const T = stuecke.reduce(function (s, x) { return s + x[2]; }, 0) || 0.3;
      return { t0: performance.now(), T: T, stuecke: stuecke, nach: b };
    }
    function fahrtStand(f, jetzt) {
      const u = Math.max(0, Math.min(1, (jetzt - f.t0) / 1000 / f.T));
      let t = (0.5 * u + 0.5 * (0.5 - 0.5 * Math.cos(Math.PI * u))) * f.T;
      for (let i = 0; i < f.stuecke.length; i++) {
        const s = f.stuecke[i];
        if (t <= s[2] || i === f.stuecke.length - 1) return s[0] + (s[1] - s[0]) * Math.min(1, t / (s[2] || 1));
        t -= s[2];
      }
      return f.nach;
    }
    function yFuer(einheit) {
      return lauf.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop +
             einheit / EINHEITEN * scrollStrecke();
    }
    function setzeScroll(einheit) {
      scroller.scrollTo({ top: Math.round(yFuer(einheit)), behavior: 'instant' });
      eigenY = scroller.scrollTop;
    }
    function haltIndex() {
      const u = fahrt ? fahrt.nach : sprung ? sprung.u : stand;
      let b = 0;
      for (let i = 1; i < HALTE.length; i++) if (Math.abs(HALTE[i] - u) < Math.abs(HALTE[b] - u)) b = i;
      return b;
    }
    function stationsSchritt(d) {
      if (fahrt || sprung || !bereit) return false;
      const j = haltIndex() + d;
      if (j < 0 || j >= HALTE.length) return false;
      fahrt = fahrtBauen(stand, HALTE[j]);
      ziel = HALTE[j]; tempo = 0;
      setzeScroll(ziel);
      anlaufen();
      return true;
    }
    function springeSofort(einheit) {
      fahrt = null; sprung = null; tempo = 0;
      ziel = stand = einheit;
      setzeScroll(einheit);
      zeichne(stand);
      anlaufen();
    }
    // Nur noch, falls jemand am Rollbalken zieht: dann folgt die Kamera gebremst.
    function folgen(dt) {
      const rest = ziel - stand, betrag = Math.abs(rest);
      const soll = Math.sign(rest) * Math.min(VMAX, Math.sqrt(2 * BESCHL * betrag) * 0.95);
      const d = soll - tempo, grenze = BESCHL * dt;
      tempo += Math.max(-grenze, Math.min(grenze, d));
      stand += tempo * dt;
      if (betrag < 0.0015 && Math.abs(tempo) < 0.01) { stand = ziel; tempo = 0; }
    }
    /* Steht die Kamera, bewegt sich nur noch das Wasser -- eine Linie
       braucht rund 14 Sekunden fuer ihren Abstand, das ist mit 30 Bildern je
       Sekunde nicht von 60 zu unterscheiden -- und auch bei 15 Bildern wandert
       sie pro Bild weit unter einem Pixel. Im Stand wird deshalb nur rund
       jedes vierte Bild gezeichnet: ein Viertel der Arbeit, und es bleibt Luft
       fuer die Videos der Tafel. Nur die Bahnkarte bleibt bei rund 30 Bildern,
       ihre Dampfwolken ziehen schneller. */
    let gezeichnet = 0, standGezeichnet = -1;
    /* Dauerdrehung am Ort: steht die Kamera an einer Station, kreist sie
       ohne Ende langsam um den Punkt (1,2 Grad je Sekunde, gut fuenf
       Minuten fuer eine Runde) -- vorher drehte sie sich nur, solange die
       Fahrt in den Halt lief, und blieb dann mit einem Mal stehen. Sie
       laeuft ueber 2,5 s weich an. Geht es weiter, laeuft der Rest (auf
       hoechstens eine halbe Runde gekuerzt) in rund zwei Sekunden aus;
       ein Flug per Klick startet ohnehin von der gedrehten Kamera aus. */
    const DREH_GRAD = 1.2;
    function drehen(dt) {
      const ruht = !sprung && !fahrt && stand === ziel && letzteK && letzteK.ort >= 0 && letzteK.sicht > 0.9;
      if (ruht) {
        drehAn = Math.min(1, drehAn + dt / 2.5);
        dreh += dt * DREH_GRAD * drehAn * drehAn * (3 - 2 * drehAn);
      } else {
        drehAn = 0;
        if (dreh) {
          dreh = ((dreh % 360) + 540) % 360 - 180;
          dreh *= Math.exp(-dt / 0.6);
          if (Math.abs(dreh) < 0.01) dreh = 0;
        }
      }
    }
    /* Guete nach dem, was ankommt: Abstaende der Bilder, solange die
       Kamera faehrt. Liegt die Mitte von 12 Abstaenden ueber 20 ms (unter
       50 Bildern je Sekunde, auch wenn nebenher ein Spiel die Grafikkarte
       belegt), zeichnet die Karte eine Stufe groeber. Laeuft sie spaeter
       wieder im Takt des Bildschirms (Takt: der kleinste Abstand im Stand),
       geht es eine Stufe hinauf -- auf eine Stufe, die schon einmal zu
       langsam war, aber fruehestens nach 20 Sekunden (sonst wechselte die
       Schaerfe hin und her). */
    const Q = { fahrt: [], stand: [], takt: 17, vorher: -1, gut: 0, sperre: 0, seit: 0 };
    function guete(jetzt, faehrt) {
      const d = Q.vorher > 0 ? jetzt - Q.vorher : 0;
      Q.vorher = jetzt;
      if (!d) return;                                         // erstes Bild nach dem Anlaufen
      const liste = faehrt ? Q.fahrt : Q.stand;
      liste.push(d);
      if (liste.length < 12) return;
      const m = liste.slice().sort(function (a, b) { return a - b; })[6];
      liste.length = 0;
      /* Im Stand wird nur jedes vierte Bild gezeichnet, die Abstaende
         liegen sonst beim Takt des Bildschirms. Liegen sie auch dort ueber
         40 ms, ist der Rechner schon mit dem Stand ueberfordert. */
      if (!faehrt) { Q.takt = Math.min(Q.takt, m); if (m < 40) return; }
      if (m > Math.max(20, Q.takt * 1.35) && gStufe < GUETE.length - 1) {
        gStufe = Math.min(GUETE.length - 1, gStufe + (m > 60 ? 2 : 1));   // sehr langsam: zwei Stufen
        Q.sperre = gStufe; Q.seit = jetzt; Q.gut = 0; groesse();
      } else if (m < Q.takt * 1.12 && gStufe > 0 && (gStufe > Q.sperre || jetzt - Q.seit > 20000)) {
        if (++Q.gut >= 3) { gStufe--; Q.gut = 0; groesse(); }
      } else Q.gut = 0;
    }
    function schleife(bild) {
      /* Die Uhr ist der Zeitstempel des Bildes, also der Takt, in dem es
         erscheint. performance.now() beim Zeichnen schwankt um einige
         Millisekunden, je nachdem, was der Hauptthread davor zu tun hatte
         (Bilder der Tafel laden) -- die Kamera landete dann ungleichmaessig
         weit, das Bild ruckelte leicht. Fahrt und Flug beginnen mit
         performance.now() beim Ereignis, der Zeitstempel des naechsten
         Bildes kann davor liegen: dann zaehlt ihr Anfang, sonst liefe die
         Kamera im ersten Bild ein Stueck rueckwaerts. */
      let jetzt = bild > 0 ? bild : performance.now();
      jetzt = Math.max(jetzt, zuletzt, sprung ? sprung.t0 : 0, fahrt ? fahrt.t0 : 0);
      if (!bereit || !sichtbar || !viewer.classList.contains('is-active') || document.hidden) {
        laeuft = false; return;
      }
      const dt = Math.min(0.05, (jetzt - zuletzt) / 1000);
      zuletzt = jetzt;
      if (sprung && jetzt - sprung.t0 >= sprung.T * 1000) sprungLanden();
      if (sprung) standGezeichnet = -1;
      else if (fahrt) {
        stand = fahrtStand(fahrt, jetzt);
        if (jetzt - fahrt.t0 >= fahrt.T * 1000) { stand = ziel = fahrt.nach; fahrt = null; }
      } else folgen(dt);
      if (!reducedMotion) drehen(dt);
      guete(jetzt, stand !== standGezeichnet || !!sprung);
      // Waehrend der Drehung jedes Bild: in jedem vierten ruckelte sie.
      if (stand !== standGezeichnet || dreh || jetzt - gezeichnet > (CFG.bahn ? 28 : 62)) {
        zeichne(stand, (jetzt / 1000) % 100000, jetzt);
        gezeichnet = jetzt; standGezeichnet = stand;
        knoepfe();
      }
      requestAnimationFrame(schleife);
    }
    function anlaufen() {
      if (laeuft || !bereit || reducedMotion) return;
      laeuft = true; zuletzt = performance.now(); Q.vorher = -1;
      requestAnimationFrame(schleife);
    }
    function anstossen() {
      if (!bereit || reducedMotion) return;
      if (Math.abs(scroller.scrollTop - eigenY) < 3) return;   // selbst gesetzt
      if (performance.now() < sperreBis) return;                // sanftes Einrasten laeuft
      /* Fremdes Scrollen: am Rollbalken gezogen, Pos1/Ende, oder der
         Schwung eines Wischens, das ausserhalb der Karte begann. Die Kamera
         springt sofort mit (wie an der Zeitleiste) statt minutenlang
         hinterherzukriechen, und ordnet sich danach an der naechsten
         Station ein. */
      fahrt = null; sprung = null; tempo = 0;
      ziel = stand = zielAusScroll();
      anlaufen();
      clearTimeout(fremdZeit);
      fremdZeit = setTimeout(einordnen, 200);
    }
    let letzterStand = 0;
    scroller.addEventListener('scroll', function () {
      // Richtung merken: einordnen() wird erst 200 ms nach dem letzten Schritt gerufen
      clearTimeout(richtungZeit);
      richtungZeit = setTimeout(function () { letzterStand = scroller.scrollTop; }, 600);
    }, { passive: true });
    let richtungZeit = null;
    let fremdZeit = null, touchEnde = -1e9, vorGeste = 0, vorGesteDrin = false;
    scroller.addEventListener('touchstart', function () { vorGeste = haltIndex(); vorGesteDrin = gepinnt(); }, { passive: true });
    scroller.addEventListener('touchend', function () { touchEnde = performance.now(); }, { passive: true });
    function einordnen() {
      if (!bereit || fahrt || sprung || !viewer.classList.contains('is-active')) return;
      const u = zielAusScroll();
      if (u <= 0.001 || u >= EINHEITEN - 0.001) {
        // Kurz vor der Karte stehen geblieben, auf sie zu: hineinrasten wie eine Seite im Buch
        const r = lauf.getBoundingClientRect(), sr = scroller.getBoundingClientRect(), h = sr.height;
        const richtung = scroller.scrollTop - letzterStand;
        if (richtung > 0 && r.top - sr.top > 2 && r.top - sr.top < h * 0.35) einrasten(false);
        else if (richtung < 0 && r.bottom - sr.top < h - 2 && r.bottom - sr.top > h * 0.65) einrasten(true);
        return;
      }
      // Schwung eines Wischens von oberhalb/unterhalb: an den Rand der Karte, nicht mitten hinein
      if (performance.now() - touchEnde < 2000 && !vorGesteDrin) { einrasten(vorGeste > 0); return; }
      let j = 0;
      for (let i = 1; i < HALTE.length; i++) if (Math.abs(HALTE[i] - u) < Math.abs(HALTE[j] - u)) j = i;
      if (Math.abs(HALTE[j] - stand) < 0.002) { setzeScroll(HALTE[j]); return; }
      fahrt = fahrtBauen(stand, HALTE[j]);
      ziel = HALTE[j];
      setzeScroll(ziel);
      anlaufen();
    }
    function gepinnt() {
      const r = lauf.getBoundingClientRect(), s = scroller.getBoundingClientRect();
      return r.top <= s.top + 2 && r.bottom >= s.bottom - 2;
    }
    // Sanft in die Karte einrasten, statt ueber sie hinwegzuschiessen
    function einrasten(amEnde) {
      sperreBis = performance.now() + 900;
      const e = amEnde ? EINHEITEN : 0;
      fahrt = null; sprung = null; tempo = 0; ziel = stand = e;
      scroller.scrollTo({ top: Math.round(yFuer(e)), behavior: 'smooth' });
      zeichne(stand);
      anlaufen();
    }
    /* Ein Mausrad liefert je Einrasten einen Sprung von rund 100 px, ein
       Touchpad dagegen einen Strom winziger Schritte (und seitlich wischt es
       auch). Deshalb zaehlt die Strecke einer Geste: erst ab 24 px faehrt
       die Kamera los, einmal je Geste -- eine Geste endet nach einer kurzen
       Pause ohne Ereignis (auch das Nachgleiten eines Touchpads gehoert noch
       dazu). */
    let radZuletzt = 0, radSumme = 0, radVerbraucht = false, radKlein = 1e9;
    scroller.addEventListener('wheel', function (e) {
      if (!bereit || reducedMotion || e.ctrlKey || !viewer.classList.contains('is-active')) return;
      const faktor = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 600 : 1;
      const dx = e.deltaX * faktor, dy = e.deltaY * faktor;
      const seitlich = Math.abs(dx) > Math.abs(dy) * 1.2;
      const delta = seitlich ? dx : dy;
      const d = Math.sign(delta);
      if (!d) return;
      const jetzt = performance.now(), pause = jetzt - radZuletzt;
      radZuletzt = jetzt;
      /* Neue Geste: nach einer Pause, bei Richtungswechsel -- oder wenn ein
         Touchpad schon fast ausgeglitten war (1-3 px) und ein neuer kraeftiger
         Wisch beginnt, ohne dass dazwischen 220 ms Ruhe lagen. Ein Mausrad
         liefert nie so kleine Schritte, Kurbeln bleibt also eine Geste. */
      const neuerWisch = radVerbraucht && !fahrt && radKlein <= 3 && Math.abs(delta) >= 10;
      if (pause >= RAD_PAUSE || Math.sign(radSumme) !== d || neuerWisch) { radSumme = 0; radVerbraucht = false; radKlein = 1e9; }
      radSumme += delta;
      if (radVerbraucht) radKlein = Math.min(radKlein, Math.abs(delta));
      const r = lauf.getBoundingClientRect(), s = scroller.getBoundingClientRect(), h = s.height;
      const oben = r.top - s.top, unten = r.bottom - s.top;
      if (jetzt < sperreBis) { if (oben < h && unten > 0) e.preventDefault(); return; }
      // Seitliches Wischen (oft "eine Seite zurueck") zieht nicht in die Karte hinein
      if (!seitlich && d > 0 && oben > 2 && oben < h * 0.9) { e.preventDefault(); einrasten(false); return; }
      if (!seitlich && d < 0 && unten < h - 2 && unten > h * 0.1) { e.preventDefault(); einrasten(true); return; }
      if (!gepinnt()) return;
      // Ueber gekuerztem Text rollt erst der Text; am Ende geht es mit
      // einer neuen Geste weiter zur naechsten Station.
      if (!seitlich && !fahrt && textRollt(e.target, d)) { radVerbraucht = true; return; }
      const i = haltIndex();
      // am Anfang nach oben, am Ende nach unten: die Seite scrollt normal weiter
      if (!fahrt && ((d < 0 && i === 0) || (d > 0 && i === HALTE.length - 1))) return;
      e.preventDefault();
      if (fahrt || radVerbraucht || Math.abs(radSumme) < 24) return;
      radVerbraucht = true;
      stationsSchritt(d);
    }, { passive: false });
    /* Kann der gekuerzte Stationstext (.eng) in diese Richtung noch rollen? */
    function textRollt(ziel, d) {
      const t = ziel && ziel.closest && ziel.closest('.karte-text.eng');
      if (!t) return false;
      return d > 0 ? t.scrollTop + t.clientHeight < t.scrollHeight - 1 : t.scrollTop > 0;
    }
    let tY = null, tRicht = 0, tFertig = false, tZiel = null;
    halt.addEventListener('touchstart', function (e) {
      tZiel = e.target;
      // Zwei Finger zoomen -- das ist kein Wischen zur naechsten Station
      // Hineingezoomt: Wischen verschiebt den Ausschnitt, nicht die Reise
      const gezoomt = window.visualViewport && window.visualViewport.scale > 1.05;
      tY = zeit.contains(e.target) || e.touches.length > 1 || gezoomt ? null : e.touches[0].clientY;
      tRicht = 0; tFertig = false;
    }, { passive: true });
    halt.addEventListener('touchmove', function (e) {
      if (e.touches.length > 1) tY = null;
      if (tY === null || !bereit || reducedMotion) return;
      const dy = tY - e.touches[0].clientY;
      if (!gepinnt()) {
        // Karte halb im Bild: das Wischen rastet ein, statt nur ein Stueck weiterzuschieben
        const r = lauf.getBoundingClientRect(), sr = scroller.getBoundingClientRect(), h = sr.height;
        const rein = (dy > 0 && r.top - sr.top > 2 && r.top - sr.top < h * 0.9) ? 1 :
                     (dy < 0 && r.bottom - sr.top < h - 2 && r.bottom - sr.top > h * 0.1) ? -1 : 0;
        if (!rein) return;
        if (e.cancelable) e.preventDefault();
        if (!tFertig && Math.abs(dy) > 24) { tFertig = true; einrasten(rein < 0); }
        return;
      }
      if (!tRicht && Math.abs(dy) > 8) {
        tRicht = dy > 0 ? 1 : -1;
        const i = haltIndex();
        if (!fahrt && ((tRicht < 0 && i === 0) || (tRicht > 0 && i === HALTE.length - 1))) tRicht = 2;
        // Wisch ueber gekuerztem Text: der Text rollt, die Karte bleibt
        if (!fahrt && textRollt(tZiel, tRicht)) tRicht = 2;
      }
      if (tRicht === 2 || !tRicht) return;
      if (e.cancelable) e.preventDefault();
      if (!tFertig && Math.abs(dy) > 36) { tFertig = true; stationsSchritt(tRicht); }
    }, { passive: false });
    halt.addEventListener('touchend', function () { tY = null; }, { passive: true });
    document.addEventListener('keydown', function (e) {
      if (!bereit || reducedMotion || !viewer.classList.contains('is-active')) return;
      // Film im Vollbild: die Tasten gehoeren dem Film, nicht der Karte dahinter.
      const fs = document.fullscreenElement;
      if ((fs && viewer.contains(fs)) || viewer.querySelector('.stage-wrap.fs-ersatz')) return;
      const tag = (e.target || {}).tagName || '';
      if (e.altKey || e.ctrlKey || e.metaKey || /^(INPUT|TEXTAREA|SELECT)$/.test(tag)) return;
      // Leertaste auf einem Knopf drueckt den Knopf, sie faehrt nicht zusaetzlich weiter
      if (e.key === ' ' && tag === 'BUTTON') return;
      const vor = ['ArrowRight', 'ArrowDown', 'PageDown', ' '].indexOf(e.key) >= 0;
      const zur = ['ArrowLeft', 'ArrowUp', 'PageUp'].indexOf(e.key) >= 0;
      if (!vor && !zur) return;
      if (!gepinnt()) {
        // Karte halb im Bild: einrasten statt mit einem Seitensprung darueber hinweg
        const r = lauf.getBoundingClientRect(), sr = scroller.getBoundingClientRect(), h = sr.height;
        const oben = r.top - sr.top, unten = r.bottom - sr.top;
        const weit = e.key === ' ' || e.key.indexOf('Page') === 0 ? h * 1.2 : h * 0.35;
        if (vor && oben > 2 && oben < weit) { e.preventDefault(); einrasten(false); }
        else if (zur && unten < h - 2 && unten > h - weit) { e.preventDefault(); einrasten(true); }
        return;
      }
      const i = haltIndex();
      if (!fahrt && ((zur && i === 0) || (vor && i === HALTE.length - 1))) return;
      e.preventDefault();
      if (!e.repeat) stationsSchritt(vor ? 1 : -1);
    });
    knopfZurueck.addEventListener('click', function () { stationsSchritt(-1); });
    knopfVor.addEventListener('click', function () { stationsSchritt(1); });
    function knoepfe() {
      const i = haltIndex();
      /* Ein abgeschalteter Knopf verliert den Fokus, und der fiel dann ins
         Leere (Enter auf "vor" bis zur letzten Station). Er geht deshalb an
         den anderen Pfeil. */
      const f = document.activeElement;
      knopfZurueck.disabled = i === 0;
      knopfVor.disabled = i === HALTE.length - 1;
      if (f === knopfZurueck && knopfZurueck.disabled && !knopfVor.disabled) knopfVor.focus({ preventScroll: true });
      if (f === knopfVor && knopfVor.disabled && !knopfZurueck.disabled) knopfZurueck.focus({ preventScroll: true });
    }
    /* Zeitleiste: ziehen oder klicken springt zu dem Tag (bei den
       Alpenkarten: zu dem Ort) unter dem Finger -- das ist der schnelle Weg
       durch die Reise, nicht das Mausrad. */
    function einheitFuerTag(t) {
      let beste = null, abst = 1e9;
      phasen.forEach(function (p) {
        if (p.art !== 'halt') return;
        if (t >= p.tagA && t <= p.tagB) {
          const n = p.tagB - p.tagA + 1;
          beste = p.ab + p.laenge * (n > 1 ? (t - p.tagA + 0.5) / n : 0.5); abst = 0;
        } else {
          const a = Math.min(Math.abs(t - p.tagA), Math.abs(t - p.tagB));
          if (a < abst) { abst = a; beste = p.ab + p.laenge * 0.5; }
        }
      });
      return beste;
    }
    let zieht = false, gezogen = -1;
    function vorspulen(x) {
      const r = zeit.getBoundingClientRect();
      const t = Math.max(0, Math.min(ANZAHL - 1, Math.floor((x - r.left) / r.width * ANZAHL)));
      if (t === gezogen) return;
      gezogen = t;
      const u = einheitFuerTag(t);
      if (u !== null) springeSofort(u);
    }
    zeit.addEventListener('pointerdown', function (e) {
      if (!bereit) return;
      zieht = true; gezogen = -1;
      try { zeit.setPointerCapture(e.pointerId); } catch (x) {}
      e.preventDefault();
      vorspulen(e.clientX);
    });
    zeit.addEventListener('pointermove', function (e) { if (zieht) vorspulen(e.clientX); });
    zeit.addEventListener('pointerup', function () { zieht = false; });
    zeit.addEventListener('pointercancel', function () { zieht = false; });
    /* Steht die Karte bildfuellend (die Buehne klebt), liegt das Korn der
       Projektseite vollstaendig unter ihr. Es wird dann nicht gezeichnet --
       sein Mischschritt ueber den ganzen Schirm faellt in jedem Bild weg,
       zu sehen war es an dieser Stelle ohnehin nicht. */
    const knopfX = viewer.querySelector('.viewer-x'), knopfW = halt.querySelector('.karte-weiter');
    function deckung() {
      /* Ohne sichtbare Karte gibt es nichts zu messen. Das Messen erzwingt
         ein Layout -- beim Laden der Startseite, fuer vier geschlossene
         Karten nacheinander, waren das zusammen ueber 100 ms Stillstand. */
      if (!sichtbar) {
        if (viewer.classList.contains('karte-deckt')) viewer.classList.remove('karte-deckt');
        if (viewer.classList.contains('x-weicht')) viewer.classList.remove('x-weicht');
        return;
      }
      const r = halt.getBoundingClientRect();
      const deckt = r.top <= 0.5 && r.bottom >= viewer.clientHeight - 0.5;
      if (viewer.classList.contains('karte-deckt') !== deckt) viewer.classList.toggle('karte-deckt', deckt);
      // Liegen die beiden Knoepfe uebereinander (mit 8 px Luft)?
      let weicht = false;
      if (!deckt && knopfX && knopfW && wurzel.classList.contains('ist-bereit') && !wurzel.classList.contains('ist-still')) {
        const a = knopfX.getBoundingClientRect(), b = knopfW.getBoundingClientRect();
        weicht = b.bottom > a.top - 8 && b.top < a.bottom + 8 && b.right > a.left - 8 && b.left < a.right + 8;
      }
      if (viewer.classList.contains('x-weicht') !== weicht) viewer.classList.toggle('x-weicht', weicht);
      /* Fuellt die Karte den Schirm, bekommt sie den Fokus (sofern er nicht
         schon in ihr oder auf einem Bedienknopf des Films liegt): Leertaste
         und Pfeile fahren dann weiter, statt etwas anderes auszuloesen. */
      const f = document.activeElement;
      if (deckt && f && f !== wurzel && !wurzel.contains(f) && f.closest && !f.closest('.stage-ui')) wurzel.focus({ preventScroll: true });
    }
    // Gezeichnet wird nur, solange die Karte im Bild ist.
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (e) {
        sichtbar = e[e.length - 1].isIntersecting;
        if (sichtbar) anlaufen(); else medienAnhalten();
        deckung();
      }, { root: scroller }).observe(lauf);
    } else { sichtbar = true; }
    document.addEventListener('visibilitychange', function () { if (!document.hidden) anlaufen(); else medienAnhalten(); });
    scroller.addEventListener('scroll', anstossen, { passive: true });
    scroller.addEventListener('scroll', deckung, { passive: true });

    /* ---- Laden, sobald die Projektseite aufgeht ---- */
    let geladen = false;
    // Die Datei liegt gepackt auf dem Server (gzip). Hat der Server sie
    // schon beim Uebertragen entpackt, fehlt die Kennung, und sie wird so
    // genommen, wie sie kommt.
    function entpacken(buf) {
      const b = new Uint8Array(buf, 0, 2);
      if (b[0] !== 0x1f || b[1] !== 0x8b) return Promise.resolve(buf);
      if (typeof DecompressionStream === 'undefined') return Promise.reject(new Error('kein Entpacken'));
      return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    }
    function lesen(buf) {
      const dv = new DataView(buf);
      const kl = dv.getUint32(0, true), nv = dv.getUint32(4, true);
      const nt = dv.getUint32(8, true), nr = dv.getUint32(12, true);
      const kopf = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 16, kl)));
      let o = 16 + kl;
      const pos = new Int16Array(buf, o, nv * 2); o += nv * 4;
      const tri = new Uint16Array(buf, o, nt); o += nt * 2 + (nt % 2 ? 2 : 0);
      const ringe = new Uint32Array(buf, o, nr); o += nr * 4;
      const tex = new Uint8Array(buf, o, kopf.tex[0] * kopf.tex[1]);
      // Punkte stehen als Schritt zum vorigen Punkt ihres Rings.
      let s = 0;
      for (let r = 0; r < nr; r++) {
        const m = ringe[r];
        for (let k = s + 1; k < s + m; k++) { pos[2 * k] += pos[2 * k - 2]; pos[2 * k + 1] += pos[2 * k - 1]; }
        s += m;
      }
      // Kanten aus den Ringen: jeder Punkt mit dem naechsten, der letzte mit
      // dem ersten -- gezaehlt je Schicht ab ihrem ersten Punkt.
      let summe = 0;
      for (let r = 0; r < nr; r++) summe += ringe[r];
      const lin = new Uint16Array(summe * 2);
      let z = 0;
      kopf.seen = kopf.seen || [];
      kopf.schichten.concat(kopf.seen).forEach(function (sch) {
        const l0 = z;
        let p = 0;
        for (let r = sch.r[0]; r < sch.r[1]; r++) {
          const m = ringe[r];
          for (let k = 0; k < m; k++) { lin[z++] = p + k; lin[z++] = p + (k + 1) % m; }
          p += m;
        }
        sch.l = [l0, z];
      });
      return { kopf: kopf, pos: pos, tri: tri, lin: lin, tex: tex, orte: kopf.orte, wege: kopf.wege };
    }
    function laden() {
      /* Erneut geoeffnet: die Seite steht wieder oben, also auch die Kamera
         wieder dort, wo die Scrollposition ist -- sonst stand sie noch am
         Ende des letzten Besuchs und flog die ganze Reise rueckwaerts. */
      if (geladen) {
        if (bereit) {
          groesse();
          // Fenster bei geschlossener Seite veraendert: die Tafel neu vermessen
          if (folge.length) tafelSetzen();
          vorbereiten(W, H); fahrt = null; stand = ziel = zielAusScroll(); tempo = 0; zeichne(stand);
        }
        return;
      }
      geladen = true;
      /* Geladen wird sofort, gerechnet erst nach der Blende: die Karte liegt
         weit unten auf der Projektseite, und Entpacken, Aufbereiten und das
         Hochladen auf die Grafikkarte kosteten auf schwaecheren Rechnern
         zusammen gut 300 ms -- genau waehrend die Projektseite aufblendet.
         Jetzt kommt jeder Schritt in eine eigene ruhige Luecke. */
      const ab = performance.now() + 1000;
      function ruhig(x) {
        return new Promise(function (fertig) {
          const warte = Math.max(0, ab - performance.now());
          setTimeout(function () {
            if ('requestIdleCallback' in window) requestIdleCallback(function () { fertig(x); }, { timeout: 300 });
            else setTimeout(function () { fertig(x); }, 16);
          }, warte);
        });
      }
      /* Das Hochladen auf die Grafikkarte (Gelaendebilder bis 4096 px) haelt
         die Seite am Stueck rund 250 ms an. Faellt das mitten ins Scrollen
         auf die Karte zu, steht das Bild sichtbar. Deshalb erst, wenn das
         Scrollen kurz ruht -- ist die Karte schon fast im Bild, sofort,
         und laenger als 5 s wird nicht gewartet. */
      function stillstand(x) {
        return new Promise(function (fertig) {
          const bis = performance.now() + 5000;
          let zuletzt = performance.now();     // ein Scrollen kurz davor zaehlt mit
          function bewegt() { zuletzt = performance.now(); }
          scroller.addEventListener('scroll', bewegt, { passive: true });
          (function pruefen() {
            const jetzt = performance.now();
            const nah = wurzel.getBoundingClientRect().top - scroller.getBoundingClientRect().top < scroller.clientHeight * 0.6;
            if (nah || jetzt - zuletzt >= 250 || jetzt >= bis) {
              scroller.removeEventListener('scroll', bewegt);
              fertig(x);
            } else setTimeout(pruefen, 60);
          })();
        });
      }
      // Das Gelaende laedt gleichzeitig; fehlt es, bleibt die Karte gestuft.
      const gelaende = CFG.gelaende ? gelaendeLaden(ruhig).catch(function (e) { console.warn('Gelaende nicht geladen:', e); return null; }) : null;
      fetch(CFG.datei).then(function (r) {
        if (!r.ok) throw new Error('Karte ' + r.status);
        return r.arrayBuffer();
      }).then(ruhig).then(entpacken).then(ruhig).then(function (buf) {
        D = lesen(buf);
        return gelaende;
      }).then(function (g) {
        GEL = g || null;
        if (GEL && GEL.abstandN && GEL.abstandN[0] === D.kopf.tex[0] && GEL.abstandN[1] === D.kopf.tex[1]) D.tex = GEL.abstand;
        return ruhig();
      }).then(function () {
        // Erst die Groesse, dann der Kontext -- sonst wird er gleich wieder umgebaut.
        try { groesse(); glAnstossen(); } catch (e) { /* dann eben beim Einrichten */ }
        return glFertig();
      }).then(ruhig).then(function () { return texturenVorab(ruhig); }).then(stillstand).then(function () {
        groesse();
        vorbereiten(W, H);
        if (!glStarten()) throw new Error('kein WebGL');
        ctx2 = linc.getContext('2d');
        bereit = true;
        if (reducedMotion) {
          wurzel.classList.add('ist-still');
          groesse();
          phasen.forEach(function (p) { if (p.art === 'ende') stand = p.ab + p.laenge; });
          zeichne(stand);
          lagen[0].textContent = CFG.zeitraum || CFG.namen.join(' · ');
          lagen[0].classList.add('ist-an'); lagen[1].classList.remove('ist-an');
        } else {
          stand = ziel = zielAusScroll();
          zeichne(stand);
          anlaufen();
          // Die Bilder der ersten Station, bevor man an der Karte ankommt.
          if (medienOrt < 0) setTimeout(function () { vorladen(0); }, 1500);
        }
        requestAnimationFrame(function () { wurzel.classList.add('ist-bereit'); });
      }).catch(function (e) {
        // Ohne Karte geht die Seite weiter; die Ursache steht in der Konsole.
        console.warn('Reisekarte "' + wurzel.dataset.karte + '" nicht geladen:', e);
        wurzel.hidden = true;
      });
    }

    /* Ueberspringen: sofort ans Ende der Karte, ohne die ganze Reise im
       Schnelldurchlauf abzuspielen -- die Anzeige springt mit, statt der
       Feder hinterherzurasen. */
    const weiter = wurzel.querySelector('.karte-weiter');
    if (weiter) weiter.addEventListener('click', function () {
      const oben = lauf.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
      fahrt = null;
      scroller.scrollTo({ top: oben + lauf.offsetHeight, behavior: 'instant' });
      eigenY = scroller.scrollTop;
      ziel = stand = EINHEITEN; tempo = 0;
      zeichne(stand);
      anlaufen();
    });

    glc.addEventListener('webglcontextlost', function (e) { e.preventDefault(); bereit = false; vorrat = new Map(); texVorrat = new Map(); }, false);
    glc.addEventListener('webglcontextrestored', function () {
      if (!D) return;
      loc = {}; puf = {}; ueberNeu = true;
      function weiter() { if (glStarten()) { bereit = true; groesse(); zeichne(stand); anlaufen(); } }
      // Die Bilder des Gelaendes sind nach dem Hochladen freigegeben: neu laden.
      if (GEL && !GEL.teile[0].rel) {
        gelaendeLaden().then(function (g) { GEL.teile = g.teile; },
                             function () { GEL = null; }).then(weiter);
      } else weiter();
    }, false);

    /* Geschlossen haelt die Karte sonst ihre Zeichenpuffer (mit
       Kantenglaettung) und die beiden Linienbilder -- auf dem Handy rund
       60 MB je Karte. Erst wenn die Seite ganz verborgen ist, damit beim
       Ausblenden nichts schwarz wird. Beim naechsten Oeffnen legt laden()
       ueber groesse() alles neu an. Kartendaten und Programme bleiben. */
    function freigeben() {
      if (!bereit) return;
      glc.width = glc.height = 1; linc.width = linc.height = 1;
      if (ueber && ueber.bilder) {
        ueber.bilder.forEach(function (t) {
          gl.bindTexture(gl.TEXTURE_2D, t);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        });
        ueber.bw = ueber.bh = 0; ueber.schluessel = '';
      }
      schildSchluessel = '';
    }
    /* Nur auf Oeffnen und Schliessen reagieren -- andere Klassenwechsel
       (etwa karte-deckt beim Scrollen) liefen sonst jedes Mal durch laden(). */
    let warAktiv = viewer.classList.contains('is-active');
    /* Das erste Laden (5 bis 9 MB) wartet, bis die Karte eine Bildschirmhoehe
       heran ist -- wer das Projekt nur fuer den Film oeffnet,
       laedt sie nicht. Am Rechner liegt sie meist schon so nah, dass es sofort
       losgeht; auf dem Handy erst beim Hinscrollen. */
    let nahOb = null;
    function naheLaden() {
      const sc = viewer.querySelector('.viewer-scroll');
      if (!sc || !('IntersectionObserver' in window)) { laden(); return; }
      if (nahOb) return;
      nahOb = new IntersectionObserver(function (es) {
        if (!es.some(function (e) { return e.isIntersecting; })) return;
        if (!viewer.classList.contains('is-active')) return;
        nahOb.disconnect(); nahOb = null;
        laden();
      }, { root: sc, rootMargin: '100% 0px' });
      nahOb.observe(wurzel);
    }
    new MutationObserver(function () {
      const aktiv = viewer.classList.contains('is-active');
      if (aktiv && !warAktiv) { if (geladen) laden(); else naheLaden(); }
      // Geschlossen: Videos der Tafel sofort still, nicht erst nach der Blende
      if (!aktiv && warAktiv) {
        medienAnhalten();
        // Ein Direktflug, der beim Schliessen noch lief, ist damit angekommen.
        if (sprung) { stand = ziel = sprung.u; sprung = null; }
      }
      warAktiv = aktiv;
      if (!aktiv && viewer.hidden) freigeben();
    }).observe(viewer, { attributes: true, attributeFilter: ['class', 'hidden'] });
    window.addEventListener('resize', function () {
      // Geschlossene Projektseite: nichts rechnen (sie haette keine Groesse);
      // beim naechsten Oeffnen wird ohnehin neu vermessen.
      if (!bereit || !viewer.classList.contains('is-active')) return;
      /* Gedreht oder Fenster verkleinert: die Karte wird kuerzer oder
         laenger, die Scrollposition in Pixeln bliebe aber stehen -- man
         landete Tage weiter, zwischen zwei Stationen. Steht man in der
         Karte, bleibt man an derselben Station. */
      const drin = !!sprung || (stand > 0.001 && stand < EINHEITEN - 0.001), station = haltIndex();
      groesse();
      // Die Tafel nach der neuen Groesse -- vorher rechnete sie mit der alten.
      if (folge.length) tafelSetzen();
      vorbereiten(W, H);
      if (drin) {
        fahrt = null; sprung = null; tempo = 0;
        ziel = stand = HALTE[Math.min(station, HALTE.length - 1)];
        setzeScroll(stand);
        clearTimeout(fremdZeit);
      } else ziel = stand = zielAusScroll();
      zeichne(stand);
    });
  }

  // Bilder in der Projektansicht laufen gestaffelt auf -- wie nacheinander
  // gesetzte Einstellungen, nicht als Block.
  document.querySelectorAll('.viewer-grid').forEach(function (grid) {
    Array.prototype.forEach.call(grid.children, function (child, i) {
      child.classList.add('reveal-media');
      child.dataset.hold = String(i * 130);
      io.observe(child);
    });
  });
  document.querySelectorAll('.viewer-text, .viewer-process').forEach(function (el) {
    el.classList.add('reveal');
    el.dataset.hold = '220';   // Text folgt dem Bild
    io.observe(el);
  });

  /* ---------- Reglerfeld ----------
     Nur sichtbar, wenn die Adresse ?regler enthaelt -- fuer alle anderen
     Besucher existiert es nicht. Jeder Regler zeigt den Wert in genau der
     Einheit, in der er oben in EINST steht; "Geaenderte Werte kopieren"
     legt eine Liste in die Zwischenablage, die sich 1:1 uebertragen laesst.
     Die Einstellungen bleiben beim Neuladen erhalten (nur in diesem
     Browser), bis "Alles zuruecksetzen" gedrueckt wird. */
  if (REGLER) (function reglerfeld() {
    const GRUPPEN = [
      ['Lichthof – Stärke und Größe', [
        ['hofDeck', 'Deckkraft (Grundwert)', 0, 1, 0.01],
        ['hofDeckAb', 'Weniger Deckkraft bei sehr hellen Höfen', 0, 0.8, 0.01],
        ['hofUeber', 'Größe: Überstand je Seite (% der Bildgröße)', 10, 300, 5]]],
      ['Lichthof – Farbe', [
        ['hofSaett', 'Nachsättigung (Faktor, 1 = Bildfarbe)', 0.5, 3, 0.05],
        ['hofDeckel', 'Obergrenze der Buntheit (0–1)', 0.1, 1, 0.01],
        ['hofAnheb', 'Helligkeit: Anhebung (Faktor)', 0.4, 2.5, 0.05],
        ['hofMin', 'Helligkeit: Untergrenze (0–255)', 0, 255, 1],
        ['hofMax', 'Helligkeit: Obergrenze (0–255)', 0, 255, 1]]],
      ['Lichthof – Verlauf (Deckkraft an der Stelle)', [
        ['hofS1', 'bei 8 % des Radius', 0, 1, 0.005],
        ['hofS2', 'bei 18 %', 0, 1, 0.005],
        ['hofS3', 'bei 30 %', 0, 1, 0.005],
        ['hofS4', 'bei 42 %', 0, 1, 0.005],
        ['hofS5', 'bei 56 %', 0, 1, 0.005],
        ['hofS6', 'bei 72 %', 0, 1, 0.005],
        ['hofS7', 'bei 86 %', 0, 1, 0.005]]],
      ['Lampenschein', [
        ['lampeDeck', 'Deckkraft', 0, 1, 0.01],
        ['lampeHell', 'Helligkeit (0–255)', 0, 255, 1]]],
      ['Textschein', [
        ['textA', 'Deckkraft oben links', 0, 0.3, 0.005],
        ['textB', 'Deckkraft unten rechts', 0, 0.3, 0.005],
        ['textRA', 'Radius oben links, max. (px)', 100, 1000, 10],
        ['textRB', 'Radius unten rechts, max. (px)', 100, 1000, 10]]],
      ['Sterne', [
        ['sternA', 'Anzahl Kachel A (PC)', 0, 1000, 5],
        ['sternB', 'Anzahl Kachel B (PC)', 0, 800, 5],
        ['sternAH', 'Anzahl Kachel A (Handy)', 0, 1500, 5],
        ['sternBH', 'Anzahl Kachel B (Handy)', 0, 1200, 5],
        ['sternR0', 'Radius schwächster Stern (px)', 0.1, 3, 0.05],
        ['sternRZ', 'Radius: Zuwachs bis zum stärksten (px)', 0, 6, 0.05],
        ['sternPot', 'Verteilung (höher = mehr schwache)', 0.5, 8, 0.1],
        ['sternW0', 'Helligkeit schwächster Stern (0–255)', 0, 255, 1],
        ['sternWZ', 'Helligkeit: Zuwachs (0–255)', 0, 255, 1],
        ['sternReich', 'Schein-Reichweite (× Radius)', 1, 5, 0.05],
        ['sternKern', 'Harter Kern (Anteil der Reichweite)', 0, 0.99, 0.01]]],
      ['Korn (Rauschen)', [
        ['kornMitte', 'Stärke Mitteltöne (Deckkraft)', 0, 0.5, 0.005],
        ['kornTiefe', 'Stärke Tiefen (Deckkraft)', 0, 0.4, 0.005]]]
    ];
    // Welche Werte als CSS-Variable wirken -- die uebrigen brauchen ein Neuzeichnen.
    const CSSVAR = {
      hofUeber: '--hof-ueber', hofS1: '--hof-s1', hofS2: '--hof-s2', hofS3: '--hof-s3', hofS4: '--hof-s4',
      hofS5: '--hof-s5', hofS6: '--hof-s6', hofS7: '--hof-s7', textA: '--textschein-a', textB: '--textschein-b',
      textRA: '--textschein-ra', textRB: '--textschein-rb', kornMitte: '--korn-mitte', kornTiefe: '--korn-tiefe'
    };
    const root = document.documentElement;
    function cssSetzen() {
      Object.keys(CSSVAR).forEach(function (k) { root.style.setProperty(CSSVAR[k], String(EINST[k])); });
    }
    cssSetzen();
    // Gespeicherte Werte gleich anwenden (Sterne sind schon mit ihnen gezeichnet).
    if (reglerHaken.hoefe) reglerHaken.hoefe();

    let warte = {};
    function spaeter(name, fn) {
      clearTimeout(warte[name]);
      warte[name] = setTimeout(fn, 180);
    }
    function speichern() {
      const geaendert = {};
      Object.keys(STANDARD).forEach(function (k) { if (EINST[k] !== STANDARD[k]) geaendert[k] = EINST[k]; });
      try { localStorage.setItem('lxr-regler', JSON.stringify(geaendert)); } catch (e) {}
    }

    const st = document.createElement('style');
    st.textContent =
      '#lxr-regler{position:fixed;top:12px;right:12px;z-index:99999;width:min(360px,calc(100vw - 24px));' +
      'max-height:calc(100dvh - 24px);display:flex;flex-direction:column;background:rgba(10,13,15,.94);' +
      'color:#e3e6e4;font:12px/1.35 system-ui,-apple-system,Segoe UI,sans-serif;border:1px solid rgba(255,255,255,.14);' +
      'border-radius:10px;box-shadow:0 12px 40px rgba(0,0,0,.5);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}' +
      '#lxr-regler.zu{width:auto}#lxr-regler.zu .rg-inhalt,#lxr-regler.zu .rg-knoepfe{display:none}' +
      '#lxr-regler .rg-kopf{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;' +
      'border-bottom:1px solid rgba(255,255,255,.1);font-weight:600;letter-spacing:.04em}' +
      '#lxr-regler .rg-inhalt{overflow:auto;padding:4px 12px 8px}' +
      '#lxr-regler details{border-bottom:1px solid rgba(255,255,255,.07);padding:6px 0}' +
      '#lxr-regler summary{cursor:pointer;font-weight:600;color:#f1e3c8;padding:4px 0}' +
      '#lxr-regler .rg-zeile{margin:8px 0 10px}' +
      '#lxr-regler .rg-name{display:flex;justify-content:space-between;gap:8px;color:#c9cfcc}' +
      '#lxr-regler .rg-name code{color:#8f9a96;font-size:11px}' +
      '#lxr-regler .rg-wert{display:flex;align-items:center;gap:8px;margin-top:3px}' +
      '#lxr-regler input[type=range]{flex:1;accent-color:#e8c48e}' +
      '#lxr-regler input[type=number]{width:74px;background:#1a1f22;color:#fff;border:1px solid rgba(255,255,255,.18);' +
      'border-radius:5px;padding:3px 5px;font:inherit}' +
      '#lxr-regler .rg-std{font-size:11px;color:#7f8986}' +
      '#lxr-regler .rg-zeile.geaendert .rg-name span{color:#f3c98b}' +
      '#lxr-regler button{font:inherit;color:#f3e6cf;background:rgba(60,44,26,.7);border:1px solid rgba(255,214,160,.5);' +
      'border-radius:6px;padding:6px 10px;cursor:pointer}' +
      '#lxr-regler .rg-knoepfe{display:flex;gap:8px;flex-wrap:wrap;padding:10px 12px;border-top:1px solid rgba(255,255,255,.1)}' +
      '#lxr-regler .rg-hinweis{font-size:11px;color:#8f9a96;padding:0 12px 10px}';
    document.head.appendChild(st);

    const feld = document.createElement('div');
    feld.id = 'lxr-regler';
    feld.innerHTML = '<div class="rg-kopf"><span>Regler</span><button type="button" class="rg-klapp">einklappen</button></div>' +
      '<div class="rg-inhalt"></div>' +
      '<div class="rg-knoepfe"><button type="button" class="rg-kopie">Geänderte Werte kopieren</button>' +
      '<button type="button" class="rg-zurueck">Alles zurücksetzen</button></div>' +
      '<div class="rg-hinweis rg-knoepfe" style="border:0;padding-top:0">Werte bleiben beim Neuladen erhalten (nur in diesem Browser). ' +
      'Die Sternzahl für Handy wirkt erst auf dem Handy.</div>';
    const inhalt = feld.querySelector('.rg-inhalt');
    const zeilen = {};

    function zeige(k) {
      const z = zeilen[k];
      z.bereich.value = EINST[k];
      z.zahl.value = EINST[k];
      z.el.classList.toggle('geaendert', EINST[k] !== STANDARD[k]);
    }
    function setze(k, v) {
      if (!isFinite(v)) return;
      EINST[k] = v;
      zeige(k);
      speichern();
      if (CSSVAR[k]) cssSetzen();
      else if (k.indexOf('stern') === 0) spaeter('sterne', function () { reglerHaken.sterne && reglerHaken.sterne(); });
      else spaeter('hoefe', function () { reglerHaken.hoefe && reglerHaken.hoefe(); });
    }

    GRUPPEN.forEach(function (g, gi) {
      const d = document.createElement('details');
      if (gi < 2) d.open = true;
      const s = document.createElement('summary');
      s.textContent = g[0];
      d.appendChild(s);
      g[1].forEach(function (e) {
        const k = e[0];
        const z = document.createElement('div');
        z.className = 'rg-zeile';
        z.innerHTML = '<div class="rg-name"><span></span><code></code></div>' +
          '<div class="rg-wert"><input type="range"><input type="number"></div>' +
          '<div class="rg-std"></div>';
        z.querySelector('.rg-name span').textContent = e[1];
        z.querySelector('.rg-name code').textContent = k;
        z.querySelector('.rg-std').textContent = 'bisher: ' + STANDARD[k];
        const bereich = z.querySelector('input[type=range]'), zahl = z.querySelector('input[type=number]');
        [bereich, zahl].forEach(function (i) { i.min = e[2]; i.max = e[3]; i.step = e[4]; });
        bereich.addEventListener('input', function () { setze(k, parseFloat(bereich.value)); });
        zahl.addEventListener('change', function () { setze(k, parseFloat(zahl.value)); });
        zeilen[k] = { el: z, bereich: bereich, zahl: zahl, name: e[1], gruppe: g[0] };
        d.appendChild(z);
        zeige(k);
      });
      inhalt.appendChild(d);
    });

    feld.querySelector('.rg-klapp').addEventListener('click', function () {
      feld.classList.toggle('zu');
      this.textContent = feld.classList.contains('zu') ? 'aufklappen' : 'einklappen';
    });
    feld.querySelector('.rg-kopie').addEventListener('click', function () {
      const zeilenText = [];
      Object.keys(zeilen).forEach(function (k) {
        if (EINST[k] !== STANDARD[k]) {
          zeilenText.push(k + ': ' + STANDARD[k] + ' -> ' + EINST[k] + '   (' + zeilen[k].gruppe + ': ' + zeilen[k].name + ')');
        }
      });
      const text = zeilenText.length ? 'Regler-Werte:\n' + zeilenText.join('\n') : 'Regler-Werte: nichts geändert';
      const knopf = this;
      function fertig(ok) {
        knopf.textContent = ok ? 'Kopiert (' + zeilenText.length + ')' : 'Kopieren ging nicht – Text steht in der Konsole';
        if (!ok) console.log(text);
        setTimeout(function () { knopf.textContent = 'Geänderte Werte kopieren'; }, 2200);
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { fertig(true); }, function () { fertig(false); });
      } else { fertig(false); }
    });
    feld.querySelector('.rg-zurueck').addEventListener('click', function () {
      Object.assign(EINST, STANDARD);
      try { localStorage.removeItem('lxr-regler'); } catch (e) {}
      Object.keys(zeilen).forEach(zeige);
      cssSetzen();
      if (reglerHaken.sterne) reglerHaken.sterne();
      if (reglerHaken.hoefe) reglerHaken.hoefe();
    });
    document.body.appendChild(feld);
  })();

})();
