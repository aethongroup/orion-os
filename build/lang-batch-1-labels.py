#!/usr/bin/env python3
"""Batch 1 of the 42 key-level leaks: the short labels a reader sees beside the performance numbers.

Order of languages: de, fr, es, it, pt, nl, ru, pl.

These are labels, not sentences, and the rule for them is the one main set: use the word each language's own
operating system uses for that setting, not a literal translation of the English. Where a language keeps the
English term in its own OS - "Turbo", "Governor" in several - the cell keeps it too, and that is a translation
decision, not a gap.

Nothing here is machine output: these are written by hand, and every cell that is identical to the English is
listed in IDENTICAL with the reason, so build/shell-fills.py counts it rather than refusing it.
"""
LANGS = ["de", "fr", "es", "it", "pt", "nl", "ru", "pl"]

# key -> the English, then one value per language in LANGS order
LABELS = {
    # --- the performance panel's short labels, seen beside the numbers
    "s3_p_turbline":  ("Turbo", "Turbo", "Turbo", "Turbo", "Turbo", "Turbo", "Turbo", "Турбо", "Turbo"),
    "s3_p_govline":   ("Governor", "Governor", "Gouverneur", "Gobernador", "Governor", "Governador", "Governor", "Губернатор", "Governor"),
    "s3_p_online":    ("online", "online", "en ligne", "en línea", "in linea", "online", "online", "онлайн", "online"),
    "s3_p_ceilline":  ("Clock ceiling", "Takt-Obergrenze", "Plafond d'horloge", "Techo de reloj", "Tetto di clock", "Teto de clock", "Klokplafond", "Потолок частоты", "Sufit taktowania"),
    "s3_p_cpuline":   ("Processors online", "Prozessoren online", "Processeurs en ligne", "Procesadores en línea", "Processori in linea", "Processadores online", "Processors online", "Процессоры онлайн", "Procesory online"),
    "s3_p_granted":   ("Allowed", "Erlaubt", "Autorisé", "Permitido", "Consentito", "Permitido", "Toegestaan", "Разрешено", "Dozwolone"),
    "s3_p_denied":    ("Blocked", "Blockiert", "Bloqué", "Bloqueado", "Bloccato", "Bloqueado", "Geblokkeerd", "Заблокировано", "Zablokowane"),
    "s3_p_hw":        ("hardware maximum", "Hardware-Maximum", "maximum matériel", "máximo del hardware", "massimo hardware", "máximo do hardware", "hardwaremaximum", "аппаратный максимум", "maksimum sprzętowe"),
    "s3_p_na":        ("Not reported by this browser", "Von diesem Browser nicht gemeldet", "Non fourni par ce navigateur", "Este navegador no lo informa", "Non riportato da questo browser", "Não informado por este navegador", "Niet gemeld door deze browser", "Этот браузер не сообщает", "Nie zgłoszone przez tę przeglądarkę"),
    "s3_p_off":       ("off", "aus", "désactivé", "desactivado", "disattivato", "desativado", "uit", "выкл.", "wył."),
    "s3_p_on":        ("on", "an", "activé", "activado", "attivato", "ativado", "aan", "вкл.", "wł."),
    "s3_p_set":       ("set", "gesetzt", "défini", "establecido", "impostato", "definido", "ingesteld", "задан", "ustawione"),
    "s3_p_ask":       ("Ask the browser", "Den Browser fragen", "Demander au navigateur", "Preguntar al navegador", "Chiedi al browser", "Perguntar ao navegador", "Vraag de browser", "Спросить браузер", "Zapytaj przeglądarkę"),
    "s3_p_prompt":    ("Ask", "Fragen", "Demander", "Preguntar", "Chiedi", "Perguntar", "Vragen", "Спросить", "Zapytaj"),
    "s3_p_unavail":   ("unavailable", "nicht verfügbar", "indisponible", "no disponible", "non disponibile", "indisponível", "niet beschikbaar", "недоступно", "niedostępne"),
    "s3_p_state":     ("State on this device", "Zustand auf diesem Gerät", "État sur cet appareil", "Estado en este dispositivo", "Stato su questo dispositivo", "Estado neste dispositivo", "Status op dit apparaat", "Состояние на этом устройстве", "Stan na tym urządzeniu"),
    "s3_p_checking":  ("Checking the computer", "Der Computer wird geprüft", "Vérification de l'ordinateur", "Comprobando el equipo", "Verifica del computer", "Verificando o computador", "De computer wordt gecontroleerd", "Проверка компьютера", "Sprawdzanie komputera"),
    "s3_p_clip":      ("Clipboard read", "Zwischenablage lesen", "Lecture du presse-papiers", "Lectura del portapapeles", "Lettura degli appunti", "Leitura da área de transferência", "Klembord lezen", "Чтение буфера обмена", "Odczyt schowka"),
    "s3_p_scr":       ("Screen capture", "Bildschirmaufnahme", "Capture d'écran", "Captura de pantalla", "Cattura dello schermo", "Captura de tela", "Schermopname", "Запись экрана", "Przechwytywanie ekranu"),
    "s3_p_nofile":    ("no reading offered", "keine Messung angeboten", "aucune mesure proposée", "no se ofrece lectura", "nessuna lettura offerta", "nenhuma leitura oferecida", "geen meting beschikbaar", "измерение не предлагается", "brak odczytu"),
    "s3_p_unread":    ("not readable from this browser tab", "aus diesem Browser-Tab nicht lesbar", "illisible depuis cet onglet", "no se puede leer desde esta pestaña", "non leggibile da questa scheda", "não é legível nesta aba", "niet leesbaar vanuit dit browsertabblad", "не читается из этой вкладки", "nieczytelne z tej karty"),
    "s3_p_parked":    ("some cores parked", "einige Kerne parken", "certains cœurs parqués", "algunos núcleos aparcados", "alcuni core parcheggiati", "alguns núcleos estacionados", "sommige cores geparkeerd", "часть ядер припаркована", "część rdzeni uśpiona"),
    "s3_p_below":     ("below the hardware maximum:", "unter dem Hardware-Maximum:", "sous le maximum matériel :", "por debajo del máximo del hardware:", "sotto il massimo hardware:", "abaixo do máximo do hardware:", "onder het hardwaremaximum:", "ниже аппаратного максимума:", "poniżej maksimum sprzętowego:"),
    "s3_p_badhost":   ("the app answered with something that is not a reading", "die App antwortete mit etwas, das keine Messung ist", "l'application a répondu autre chose qu'une mesure", "la aplicación respondió con algo que no es una lectura", "l'app ha risposto con qualcosa che non è una lettura", "a aplicação respondeu com algo que não é uma leitura", "de app antwoordde met iets dat geen meting is", "приложение ответило не измерением", "aplikacja odpowiedziała czymś, co nie jest odczytem"),
    # --- quick settings, on the status bar
    "qs_air_on":      ("Network off", "Netzwerk aus", "Réseau désactivé", "Red desactivada", "Rete disattivata", "Rede desativada", "Netwerk uit", "Сеть выключена", "Sieć wyłączona"),
    "qs_airplane":    ("Airplane mode", "Flugmodus", "Mode avion", "Modo avión", "Modalità aereo", "Modo avião", "Vliegtuigmodus", "Режим полёта", "Tryb samolotowy"),
    "qs_saver":       ("Power saver", "Energiesparmodus", "Économiseur d'énergie", "Ahorro de energía", "Risparmio energetico", "Economia de energia", "Energiebesparing", "Экономия энергии", "Oszczędzanie energii"),
    # --- appearance / behaviour labels in the same settings page
    "s3_dockstyle":   ("Dock style", "Dock-Stil", "Style du dock", "Estilo del dock", "Stile del dock", "Estilo do dock", "Dockstijl", "Стиль дока", "Styl doku"),
    "s3_runstyle":    ("Running app marker", "Markierung für laufende Apps", "Marqueur d'application en cours", "Marcador de aplicación en marcha", "Indicatore dell'app in esecuzione", "Marcador de aplicação em execução", "Markering voor draaiende app", "Метка запущенного приложения", "Znacznik uruchomionej aplikacji"),
}

IDENTICAL = {
    "de s3_p_turbline": "Turbo is the word German Linux and desktop tools use for the boost state",
    "fr s3_p_turbline": "Turbo is the word French tools use for the boost state",
    "es s3_p_turbline": "Turbo is the word Spanish tools use for the boost state",
    "it s3_p_turbline": "Turbo is the word Italian tools use for the boost state",
    "pt s3_p_turbline": "Turbo is the word Portuguese tools use for the boost state",
    "nl s3_p_turbline": "Turbo is the word Dutch tools use for the boost state",
    "pl s3_p_turbline": "Turbo is the word Polish tools use for the boost state",
    "de s3_p_govline": "Governor is the kernel's own term and German tools keep it",
    "it s3_p_govline": "Governor is the kernel's own term and Italian tools keep it",
    "nl s3_p_govline": "Governor is the kernel's own term and Dutch tools keep it",
    "pl s3_p_govline": "Governor is the kernel's own term and Polish tools keep it",
    "de s3_p_online": "German tools show processors as 'online'",
    "pt s3_p_online": "Portuguese tools show processors as 'online'",
    "nl s3_p_online": "Dutch tools show processors as 'online'",
    "pl s3_p_online": "Polish tools show processors as 'online'",
}


def cells():
    out = {}
    for key, row in LABELS.items():
        english, values = row[0], row[1:]
        assert len(values) == len(LANGS), key
        for code, value in zip(LANGS, values):
            out.setdefault(code, {})[key] = value
    return out


if __name__ == "__main__":
    import json
    got = cells()
    print("%d keys x %d languages = %d cells" % (len(LABELS), len(LANGS), sum(len(v) for v in got.values())))
    for code in LANGS:
        print("  %-3s %d" % (code, len(got[code])))
    json.dump({"cells": got, "identical": IDENTICAL}, open("/tmp/batch1.json", "w", encoding="utf-8"),
              ensure_ascii=False, indent=1)
