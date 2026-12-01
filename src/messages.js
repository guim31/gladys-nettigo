// -----------------------------------------------------------------------------
// Texts sent from the container (action reports, connection status, errors,
// scene variables), in the four languages of the Gladys interface. Entries are
// strings or functions of one parameter object. German says "du", Spanish
// "usted".
// -----------------------------------------------------------------------------

export const INIT_FAILED = {
  en: 'Initialization failed, check the integration logs.',
  fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
  de: 'Initialisierung fehlgeschlagen, sieh dir die Protokolle der Integration an.',
  es: 'La inicialización ha fallado, consulte los registros de la integración.',
};

// Shown by Gladys under the integration name when it is not connected.
export const CONNECTION_TEXT = {
  noSensor: {
    en: 'No Nettigo Air Monitor found. Check that it is on the same network, or enter its IP address.',
    fr: "Aucun Nettigo Air Monitor trouvé. Vérifiez qu'il est sur le même réseau, ou saisissez son adresse IP.",
    de: 'Kein Nettigo Air Monitor gefunden. Prüfe, ob er im selben Netzwerk ist, oder gib seine IP-Adresse ein.',
    es: 'No se ha encontrado ningún Nettigo Air Monitor. Compruebe que está en la misma red o introduzca su dirección IP.',
  },
  credentials: {
    en: 'A Nettigo Air Monitor asks for a user name and a password: enter those of its web interface.',
    fr: "Un Nettigo Air Monitor demande un nom d'utilisateur et un mot de passe : saisissez ceux de son interface web.",
    de: 'Ein Nettigo Air Monitor verlangt Benutzername und Passwort: Gib die seiner Weboberfläche ein.',
    es: 'Un Nettigo Air Monitor pide un nombre de usuario y una contraseña: introduzca los de su interfaz web.',
  },
  noAnswer: {
    en: 'No Nettigo Air Monitor answers.',
    fr: 'Aucun Nettigo Air Monitor ne répond.',
    de: 'Kein Nettigo Air Monitor antwortet.',
    es: 'Ningún Nettigo Air Monitor responde.',
  },
};

// Errors of a scene action or a configuration action (thrown: shown in red).
export const ERRORS = {
  en: {
    unknown: 'Unknown Nettigo Air Monitor: search again from the integration configuration.',
    noAnswer: ({ name }) => `${name} does not answer.`,
    noReading: ({ name }) => `${name} has no dust reading yet.`,
    none: 'No Nettigo Air Monitor found.',
  },
  fr: {
    unknown:
      "Nettigo Air Monitor inconnu : relancez la recherche depuis la configuration de l'intégration.",
    noAnswer: ({ name }) => `${name} ne répond pas.`,
    noReading: ({ name }) => `${name} n'a pas encore de mesure de particules.`,
    none: 'Aucun Nettigo Air Monitor trouvé.',
  },
  de: {
    unknown:
      'Unbekannter Nettigo Air Monitor: Starte die Suche in der Konfiguration der Integration erneut.',
    noAnswer: ({ name }) => `${name} antwortet nicht.`,
    noReading: ({ name }) => `${name} hat noch keinen Feinstaub-Messwert.`,
    none: 'Kein Nettigo Air Monitor gefunden.',
  },
  es: {
    unknown:
      'Nettigo Air Monitor desconocido: vuelva a buscar desde la configuración de la integración.',
    noAnswer: ({ name }) => `${name} no responde.`,
    noReading: ({ name }) => `${name} aún no tiene medición de partículas.`,
    none: 'No se ha encontrado ningún Nettigo Air Monitor.',
  },
};

// Pieces of the search report.
export const REPORTS = {
  en: {
    count: ({ total, reachable }) => `${total} sensor(s), ${reachable} answering:`,
    unreachable: 'not answering',
    toDiscovery: 'Open the Discover tab to add the new ones.',
    noMdns: 'Automatic discovery (mDNS) through Gladys is unavailable: enter the IP addresses.',
    credentials: ({ list }) =>
      `${list}: asks for a user name and a password, enter those of its web interface.`,
    ignored: ({ list }) => `Ignored addresses: ${list}.`,
  },
  fr: {
    count: ({ total, reachable }) => `${total} capteur(s), ${reachable} répondent :`,
    unreachable: 'ne répond pas',
    toDiscovery: "Ouvrez l'onglet Découverte pour ajouter les nouveaux.",
    noMdns:
      'La découverte automatique (mDNS) par Gladys est indisponible : saisissez les adresses IP.',
    credentials: ({ list }) =>
      `${list} : demande un nom d'utilisateur et un mot de passe, saisissez ceux de son interface web.`,
    ignored: ({ list }) => `Adresses ignorées : ${list}.`,
  },
  de: {
    count: ({ total, reachable }) => `${total} Sensor(en), davon ${reachable} erreichbar:`,
    unreachable: 'antwortet nicht',
    toDiscovery: 'Öffne den Tab „Entdecken“, um die neuen hinzuzufügen.',
    noMdns:
      'Die automatische Erkennung (mDNS) über Gladys ist nicht verfügbar: Gib die IP-Adressen ein.',
    credentials: ({ list }) =>
      `${list}: verlangt Benutzername und Passwort, gib die seiner Weboberfläche ein.`,
    ignored: ({ list }) => `Ignorierte Adressen: ${list}.`,
  },
  es: {
    count: ({ total, reachable }) => `${total} sensor(es), ${reachable} responden:`,
    unreachable: 'no responde',
    toDiscovery: 'Abra la pestaña Descubrir para añadir los nuevos.',
    noMdns:
      'El descubrimiento automático (mDNS) a través de Gladys no está disponible: introduzca las direcciones IP.',
    credentials: ({ list }) =>
      `${list}: pide un nombre de usuario y una contraseña, introduzca los de su interfaz web.`,
    ignored: ({ list }) => `Direcciones ignoradas: ${list}.`,
  },
};

// The CAQI levels, as words (widget, scene variables and outputs).
export const LEVEL_TEXT = {
  very_low: { en: 'Very good', fr: 'Très bonne', de: 'Sehr gut', es: 'Muy buena' },
  low: { en: 'Good', fr: 'Bonne', de: 'Gut', es: 'Buena' },
  medium: { en: 'Medium', fr: 'Moyenne', de: 'Mittel', es: 'Media' },
  high: { en: 'Poor', fr: 'Mauvaise', de: 'Schlecht', es: 'Mala' },
  very_high: { en: 'Very poor', fr: 'Très mauvaise', de: 'Sehr schlecht', es: 'Muy mala' },
};

// The sentence of the scene action: "Air quality good (CAQI 32) · PM2.5 8 µg/m³ · PM10 15 µg/m³".
export const SUMMARY = {
  en: ({ level, caqi }) => `Air quality ${level.toLowerCase()} (CAQI ${caqi})`,
  fr: ({ level, caqi }) => `Qualité de l'air ${level.toLowerCase()} (CAQI ${caqi})`,
  de: ({ level, caqi }) => `Luftqualität ${level.toLowerCase()} (CAQI ${caqi})`,
  es: ({ level, caqi }) => `Calidad del aire ${level.toLowerCase()} (CAQI ${caqi})`,
};

/** One entry of a table, in every language: `{ en, fr, de, es }`. */
export function render(table, key, params = {}) {
  return Object.fromEntries(
    Object.entries(table).map(([language, entries]) => {
      const entry = entries[key];
      return [language, typeof entry === 'function' ? entry(params) : entry];
    }),
  );
}

/** Several multi-language texts, joined by a space in each language. */
export function join(...texts) {
  return Object.fromEntries(
    Object.keys(texts[0]).map((language) => [
      language,
      texts.map((text) => text[language]).join(' '),
    ]),
  );
}

/**
 * A failure shown in red by Gladys, in the user's language: the message is
 * the multi-language object itself (what the SDK sends in the ack).
 */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}
