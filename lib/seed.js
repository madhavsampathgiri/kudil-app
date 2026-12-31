// Starting content, taken from the Kudil prototype. After first start, edit it in Ayya's admin instead.
const fs = require('node:fs'), path = require('node:path');
const text = (name) => fs.readFileSync(path.join(__dirname, '..', 'content', `${name}.md`), 'utf8').replace(/\r/g, '').trim();
const announced = 'A session with Ayya, announced to waitlisted registrants. Registration is for the journey, not for a single session — registrants are waitlisted, and each session is announced to them.';
const live = (date, category, subject = '') => ({ kind: 'announced', title: 'Session with Ayya', subject, category, minutes: 120, description: announced, date, time: '7:00 – 9:00 PM' });
const rec = (title, category, minutes, description) => ({ kind: 'recorded', title, subject: title, category, minutes, description });
module.exports = {
  sessions: [
    live('2026-12-31', 'Circle', 'Metacognition and Awareness'),
    live('2027-01-07', 'Practice'), live('2027-01-14', 'Guidance'), live('2027-01-21', 'Healing'),
    rec('Foundations of a Fearless Life', 'Teaching', 22, 'A recorded teaching on the three habits that quietly build courage: breath, honesty, and beginning again.'),
    rec('Breathwork for Anxious Evenings', 'Practice', 15, 'A recorded guided practice to unwind a racing mind before sleep. Best listened to somewhere comfortable.'),
    rec('You Are Not Your Worst Thought', 'Teaching', 18, 'A recorded talk and reflection exercise on creating distance from harsh self-talk.'),
  ],
  teachings: [
    { title: 'Metacognition and Awareness', subtitle: 'Who is driving your life?', date: '2026-12-31', summary: 'We do not need to believe every thought, obey every emotion, or react to every impulse. Cognition reacts. Metacognition reflects. Awareness rests — and from that rest, the right response arises.', body: text('metacognition'), image: 'who-is-driving.jpg' },
    { title: 'Kudil 2026 — Lessons summary for consolidation', body: text('lessons-summary') },
    { title: 'So what?', date: '2026-12-24', summary: 'How often do we say, “SO WHAT?” Perhaps the greatest obstacle to our spiritual growth is not what we do not know, but what we know and repeatedly choose to ignore.', body: text('so-what'), image: 'so-what.jpg' },
    { title: 'The Greatest Obstacle to Presence: “This Too Shall Pass”', date: '2026-12-17', summary: 'Don’t use impermanence as an excuse to be absent from your own life. “Let everything pass, but never let your awareness pass through life asleep.”', body: text('this-too-shall-pass') },
    { title: 'Human emotions', date: '2026-12-10', body: text('human-emotions') },
    { title: 'Mid-Pattern awareness', date: '2026-12-03', body: text('mid-pattern') },
    { title: 'The Law of Limiting Factors for Spiritual Growth', body: text('limiting-factors'), image: 'barrel.jpg' },
  ],
  posts: [
    { topic: 'Welcome', created_at: '2026-11-09 09:00:00', body: "Welcome to Kudil — our little home for a fearless, peaceful life. You don't need to be 'good at meditation' to belong here. Start with today's teaching, register for the journey so sessions can be announced to you, and share honestly. We're glad you're here." },
    { topic: 'Sessions', created_at: '2026-11-09 09:01:00', body: 'Sessions with Ayya are announced to waitlisted registrants. Registration is for the journey, not for a single session — register for the journey in the Sessions tab, and you will be confirmed straight away onto the waitlist. The announced sessions are listed there too. Come as you are — listening quietly is full participation.' },
    { topic: 'Guidance', created_at: '2026-11-09 09:02:00', body: 'A gentle reminder: asking for one-to-one guidance is not a sign that your practice has failed. Sometimes the bravest practice is letting someone sit with you in it.' },
  ],
};
