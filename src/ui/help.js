// Help modal (ported from v1 openHelp).

import { showModal, closeModal } from "./modal.js";

export function openHelp() {
  showModal({
    title: "How to use the tracker",
    bodyHtml: `
      <div style="line-height: 1.6; max-height: 60vh; overflow-y: auto; padding-right: 10px;">
        <p>This app is designed to help you balance your goals by tracking your tasks against the actual time you have available.</p>

        <hr style="margin: 15px 0; border: 0; border-top: 1px solid #ccc;" />

        <h4 style="margin-bottom: 5px;">Setting Your Timeframes</h4>
        <p style="margin-top: 0; font-size: 0.95em;">
          Start by setting up through which time scales (daily, weekly, etc.) you want to set goals for. You can always tweak the duration and start date later by clicking the gear icon. As you work, the app will automatically measure your progress against these periods.
        </p>

        <h4 style="margin-bottom: 5px;">Working on Tasks</h4>
        <p style="margin-top: 0; font-size: 0.95em;">
          Once your scales are set, create some tasks. Clicking the gear icon on any task lets you assign specific time goals for it across each of your active time scales.<br>When you're ready to focus, simply click a task to start its timer. To pause it, just click it again or select a different task to switch what you are working on.
        </p>

        <h4 style="margin-bottom: 5px;">Managing Your Schedule</h4>
        <p style="margin-top: 0; font-size: 0.95em;">
          The Agenda is your daily schedule broken into 15-minute chunks. By clicking and dragging across the grid, you can block out times when you are asleep or busy. The app subtracts these red blocks from your active Time Scales, giving you a better picture of your actual workable hours.
        </p>

        <h4 style="margin-bottom: 5px;">Audio information</h4>
        <p style="margin-top: 0; font-size: 0.95em;">
          Make sure your volume is up so the app can guide you. You'll hear a single chime when you cross a specific time goal, a double chime when an entire task is completely finished, and three chimes when a full Time Scale wraps up.<br>If your schedule gets tight and you need to start working within the next 5 minutes to meet your goals, a ringing alarm will inform you.
        </p>

        <h4 style="margin-bottom: 5px;">Friends</h4>
        <p style="margin-top: 0; font-size: 0.95em;">
          Sign in to connect with friends. Open the <strong>Friends</strong> button in the header to see a QR code and an invite link you can copy. Send the link to a friend through a messaging service, or let them scan the QR code with their phone camera to open it: when they open your link, you are added to each other's friend lists. Opening your own link just reminds you that you can't befriend yourself.<br>While the Friends modal is open, friends can see what you are working on and how your tasks, time scales, and statistics are progressing by reading your own data directly — there is no separate public snapshot to publish. Your display name is stored with your settings and can be edited under <strong>Settings → Profile</strong>.
        </p>

        <h4 style="margin-bottom: 5px;">Resetting</h4>
        <p style="margin-top: 0; font-size: 0.95em;">
          You can reset all timers and start all timescales over again by clicking the "Reset work" button on the top right.
        </p>
      </div>`,
    submitLabel: "Let's go!",
    onSubmit: () => closeModal("modal"),
  });
}
