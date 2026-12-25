// The plugin's texts people read: its ticks' labels, its kind's and view's titles, its buttons and lines.

import { schedulesPlugin } from "./plugin.ts";

export const messages = schedulesPlugin.messages({
	en: {
		kindTitle: "Schedule",
		view: "Schedule",
		tickRead: "Read",
		tickEdit: "Edit",
		tickRun: "Run now",
		runNow: "Run now",
		enable: "Enable",
		disable: "Disable",
		nextRun: (at: string) => `Next run ${at}`,
		lastRun: (at: string) => `Last run ${at}`,
		noNextRun: "No next run",
		runsOf: (count: number) => (count === 1 ? "1 run" : `${count} runs`),
		statusScheduled: "scheduled",
		statusDone: "done — fired",
		statusMaxed: "done — run limit reached",
		statusExpired: "done — expired",
		statusError: "last delivery failed",
		everyMs: (text: string) => `every ${text}`,
		onceAt: (at: string) => `once, ${at}`,
		cron: (expr: string, tz: string) => `${expr} (${tz})`,
	},
});
