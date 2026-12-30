// The plugin's texts people read: tick labels, titles, controls, errors and the settings form.
// Every locale carries the same keys; a German reader gets German, never the English fallback.

import { handsFreePlugin } from "./plugin.ts";

export const messages = handsFreePlugin.messages({
	en: {
		kindTitle: "Speech",
		tickManage: "Manage",
		modeOn: "Hands-free on",
		modeOff: "Hands-free",
		dictate: "Dictate",
		starting: "Starting…",
		stop: "Stop",
		noAudio: "No audio was recorded.",
		transcribeUnreachable: "Transcription failed — Pi Roam could not be reached. Please try again.",
		recordingFailed: "Recording failed — please try again.",
		micSecure: "Microphone needs a secure page (localhost or https) in a browser that allows the mic.",
		micOtherPane: "Hands-free is already listening in another pane.",
		micRefused: "Microphone access was refused.",
		noRecorder: "This browser cannot record audio.",
		readAloudUnreachable: "Read-aloud failed — please try again.",
		manageOnly: "Only people with the Manage tick on Speech can change these settings.",
		sttUrlLabel: "Speech-to-text URL",
		sttModelLabel: "Speech-to-text model",
		ttsUrlLabel: "Text-to-speech URL",
		ttsModelLabel: "Text-to-speech model",
		ttsVoiceLabel: "Text-to-speech voice",
		apiKeyRefLabel: "API key environment reference",
		settingsHelp:
			"Services must speak the OpenAI-compatible speech APIs (/audio/transcriptions and /audio/speech). For the key, enter only an environment reference like $MY_SPEECH_KEY — set that variable on the machine running Pi Roam; the key itself is never stored here. A key sent to an http:// service URL travels in plain text on your network — use https:// service URLs.",
		saveSettings: "Save speech settings",
		badUrl: (label: string) => `${label} must start with http:// or https://`,
		badKeyRef: "API key must be an environment reference like $MY_KEY — the key itself is never stored here.",
		settingsInvalid: "Those speech settings are not valid — check the URLs and the key reference.",
		setupFirst: "Set up speech services first in Settings → Speech.",
		signInRejected: "Your sign-in was not accepted — reload the page and sign in again.",
		mustDictate: "You must be signed in to dictate.",
		mustHear: "You must be signed in to hear replies read aloud.",
		clipTooLarge: (detail: string) => detail || "That recording is too large — record a shorter clip.",
		noUsableAudio: (detail: string) => detail || "No usable audio was recorded — please try again.",
		transcriptionFailed: (detail: string) => detail || "Transcription failed — please try again.",
		readAloudFailed: (detail: string) => detail || "Read-aloud failed — please try again.",
		transcriptionFailedStatus: (status: number) => `Transcription failed (status ${status}) — please try again.`,
		readAloudFailedStatus: (status: number) => `Read-aloud failed (status ${status}) — please try again.`,
	},
	de: {
		kindTitle: "Sprache",
		tickManage: "Verwalten",
		modeOn: "Freihändig an",
		modeOff: "Freihändig",
		dictate: "Diktieren",
		starting: "Startet…",
		stop: "Stopp",
		noAudio: "Es wurde kein Audio aufgenommen.",
		transcribeUnreachable:
			"Die Transkription ist fehlgeschlagen — Pi Roam konnte nicht erreicht werden. Bitte versuche es erneut.",
		recordingFailed: "Die Aufnahme ist fehlgeschlagen — bitte versuche es erneut.",
		micSecure:
			"Das Mikrofon braucht eine sichere Seite (localhost oder https) in einem Browser, der das Mikrofon erlaubt.",
		micOtherPane: "Freihändig hört bereits in einem anderen Bereich zu.",
		micRefused: "Der Mikrofonzugriff wurde abgelehnt.",
		noRecorder: "Dieser Browser kann kein Audio aufnehmen.",
		readAloudUnreachable: "Das Vorlesen ist fehlgeschlagen — bitte versuche es erneut.",
		manageOnly: "Nur Personen mit der Verwalten-Berechtigung für Sprache können diese Einstellungen ändern.",
		sttUrlLabel: "URL für Sprache-zu-Text",
		sttModelLabel: "Modell für Sprache-zu-Text",
		ttsUrlLabel: "URL für Text-zu-Sprache",
		ttsModelLabel: "Modell für Text-zu-Sprache",
		ttsVoiceLabel: "Stimme für Text-zu-Sprache",
		apiKeyRefLabel: "Umgebungsreferenz für den API-Schlüssel",
		settingsHelp:
			"Die Dienste müssen die OpenAI-kompatiblen Sprach-APIs sprechen (/audio/transcriptions und /audio/speech). Gib für den Schlüssel nur eine Umgebungsreferenz wie $MY_SPEECH_KEY ein — setze diese Variable auf der Maschine, auf der Pi Roam läuft; der Schlüssel selbst wird hier nie gespeichert. Ein Schlüssel, der an eine http://-Dienst-URL gesendet wird, reist im Klartext über dein Netzwerk — verwende https://-Dienst-URLs.",
		saveSettings: "Spracheinstellungen speichern",
		badUrl: (label: string) => `${label} muss mit http:// oder https:// beginnen`,
		badKeyRef:
			"Der API-Schlüssel muss eine Umgebungsreferenz wie $MY_KEY sein — der Schlüssel selbst wird hier nie gespeichert.",
		settingsInvalid: "Diese Spracheinstellungen sind ungültig — prüfe die URLs und die Schlüsselreferenz.",
		setupFirst: "Richte zuerst die Sprachdienste in Einstellungen → Sprache ein.",
		signInRejected: "Deine Anmeldung wurde nicht akzeptiert — lade die Seite neu und melde dich erneut an.",
		mustDictate: "Du musst angemeldet sein, um zu diktieren.",
		mustHear: "Du musst angemeldet sein, um Antworten vorgelesen zu bekommen.",
		clipTooLarge: (detail: string) => detail || "Diese Aufnahme ist zu groß — nimm einen kürzeren Clip auf.",
		noUsableAudio: (detail: string) =>
			detail || "Es wurde kein brauchbares Audio aufgenommen — bitte versuche es erneut.",
		transcriptionFailed: (detail: string) =>
			detail || "Die Transkription ist fehlgeschlagen — bitte versuche es erneut.",
		readAloudFailed: (detail: string) => detail || "Das Vorlesen ist fehlgeschlagen — bitte versuche es erneut.",
		transcriptionFailedStatus: (status: number) =>
			`Transkription fehlgeschlagen (Status ${status}) — bitte versuche es erneut.`,
		readAloudFailedStatus: (status: number) =>
			`Vorlesen fehlgeschlagen (Status ${status}) — bitte versuche es erneut.`,
	},
});
