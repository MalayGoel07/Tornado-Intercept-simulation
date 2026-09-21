document.addEventListener("DOMContentLoaded",()=>{
const cards=document.querySelectorAll(".card,.equipment-card,.probe-guide,.tornado-guide,.quick-start");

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
"ArrowUp","ArrowLeft","ArrowDown","ArrowRight","Space"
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
});
