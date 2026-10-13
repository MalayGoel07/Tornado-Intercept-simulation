document.addEventListener("DOMContentLoaded",()=>{
const cards=document.querySelectorAll(".card,.equipment-card,.probe-guide,.tornado-guide,.evolution-guide,.repair-guide,.fuel-guide,.quick-start");

if("IntersectionObserver" in window){
const observer=new IntersectionObserver((entries,obs)=>{
entries.forEach(entry=>{
if(!entry.isIntersecting)return;
entry.target.classList.add("visible");
obs.unobserve(entry.target);
});
},{threshold:0.12});
cards.forEach(card=>observer.observe(card));
}else{
cards.forEach(card=>card.classList.add("visible"));
}

const supportedKeys=new Set([
"KeyW","KeyA","KeyS","KeyD",
"ArrowUp","ArrowLeft","ArrowDown","ArrowRight","Space",
"KeyF","KeyR"
]);

window.addEventListener("keydown",event=>{
if(!supportedKeys.has(event.code))return;
const keyName=event.code==="Space"
?"SPACE"
:event.code.replace("Key","").replace("Arrow","");
document.querySelectorAll("kbd").forEach(key=>{
key.classList.toggle(
"pressed",
key.textContent.trim().toUpperCase()===keyName.toUpperCase()
);
});
});

window.addEventListener("keyup",()=>{
document.querySelectorAll("kbd").forEach(key=>{
key.classList.remove("pressed");
});
});

const evolutionCopy={
forming:["Forming · usually near EF1 strength","The funnel begins high in the cloud base. The inner circulation appears first, then the cloud cluster slowly expands outward."],
growing:["Growing · current EF class rises","The storm organizes from the core outward. Wind, size, damage and radar confidence increase as the current class climbs."],
peak:["Peak · strongest current class","The tornado holds near its peak class for a while. Keep distance, use the correct vehicle and deploy probes before the core reaches you."],
decaying:["Decaying · current EF class falls","The outer cloud shells fade first and the inner circulation weakens last. A falling EF class does not mean the storm is immediately safe."]
};
document.querySelectorAll(".evolution-tab").forEach(tab=>{
tab.addEventListener("click",()=>{
const phase=tab.dataset.phase;
const panel=document.querySelector("[data-phase-panel]");
const copy=evolutionCopy[phase];
if(!panel||!copy)return;
document.querySelectorAll(".evolution-tab").forEach(button=>{
const selected=button===tab;
button.classList.toggle("active",selected);
button.setAttribute("aria-selected",String(selected));
});
panel.querySelector("strong").textContent=copy[0];
panel.querySelector("p").textContent=copy[1];
});
});
});
