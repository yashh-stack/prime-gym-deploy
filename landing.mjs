import {mkdir,writeFile,copyFile} from 'node:fs/promises';
const target=new URL(process.env.FORM_APP_URL);
if(!/^https:\/\/[a-z0-9-]+\.streamlit\.app\/$/.test(target.href))throw Error('Set FORM_APP_URL to the actual Streamlit deployment');
await mkdir('work/landing',{recursive:true});
await copyFile('site/gym.css','work/landing/gym.css');
await writeFile('work/landing/index.html',`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Form · Workout tracker</title><link rel="stylesheet" href="gym.css"><main><header>FORM <span>PRIME / FITNESS</span></header><h1>Count your reps on your device.</h1><p>Track squats, curls or push-ups using a side view. Start with a simulated set to see how the counter works.</p><section><h2>From camera to count</h2><p>Choose a goal and use your camera or a saved video. Pose tracking stays in the browser. An optional encrypted journal saves sets on this device.</p><a href="${target.href}">Open the Streamlit trainer →</a></section><footer>Educational preview. Tracking can miss movements. Use the device check before starting.</footer></main></html>`);
