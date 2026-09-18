document.addEventListener("DOMContentLoaded", () => {

    // Small reveal animation for the tutorial cards
    const cards = document.querySelectorAll(".card");

    if ("IntersectionObserver" in window) {

        const observer = new IntersectionObserver((entries, obs) => {

            entries.forEach((entry) => {

                if (!entry.isIntersecting) return;

                entry.target.classList.add("visible");

                obs.unobserve(entry.target);
            });

        }, {
            threshold: 0.12
        });

        cards.forEach((card) => {
            observer.observe(card);
        });

    } else {

        cards.forEach((card) => {
            card.classList.add("visible");
        });

    }


    // Keyboard controls shown in the tutorial
    const supportedKeys = new Set([
        "KeyW",
        "KeyA",
        "KeyS",
        "KeyD",
        "ArrowUp",
        "ArrowLeft",
        "ArrowDown",
        "ArrowRight",
        "Space"
    ]);


    // Highlight the corresponding key when pressed
    window.addEventListener("keydown", (event) => {

        if (!supportedKeys.has(event.code)) return;

        const keyName =
            event.code === "Space"
                ? "SPACE"
                : event.code
                    .replace("Key", "")
                    .replace("Arrow", "");


        document.querySelectorAll("kbd").forEach((key) => {

            key.classList.toggle(
                "pressed",
                key.textContent.trim().toUpperCase() ===
                keyName.toUpperCase()
            );

        });

    });


    // Remove key highlight when released
    window.addEventListener("keyup", () => {

        document.querySelectorAll("kbd").forEach((key) => {
            key.classList.remove("pressed");
        });

    });

});