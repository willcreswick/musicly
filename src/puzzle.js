const titleElement = document.getElementById("puzzle-title");
const contentElement = document.getElementById("puzzle-content");

function showPuzzleError(message) {
    const error = document.createElement("p");
    error.className = "error-message";
    error.textContent = message;
    contentElement.replaceChildren(error);
}

function isHttpsUrl(value) {
    try {
        return new URL(value).protocol === "https:";
    } catch {
        return false;
    }
}

function normalizeSongPart(value) {
    return value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim();
}

function isAlternateVersion(title) {
    return /\b(live|radio edit|radio version|single version|concert|karaoke)\b/i.test(title);
}

function canonicalSongTitle(title) {
    return title
        .replace(/\s*[\[(][^\])]*(?:live|radio edit|radio version|single version|concert|karaoke)[^\])]*[\])]/gi, "")
        .replace(/\s*[-–—]\s*(?:live|radio edit|radio version|single version|concert|karaoke)\b.*$/i, "")
        .trim();
}

function loadPuzzle() {
    const encodedPuzzle = new URLSearchParams(window.location.search).get("puzzle");
    if (!encodedPuzzle) {
        showPuzzleError("This link does not contain a puzzle.");
        return;
    }

    let puzzle;
    try {
        puzzle = JSON.parse(decodeURIComponent(atob(encodedPuzzle)));
    } catch {
        showPuzzleError("This puzzle link is invalid or incomplete.");
        return;
    }

    if (
        !puzzle ||
        typeof puzzle.title !== "string" ||
        !Array.isArray(puzzle.hints) ||
        puzzle.hints.length === 0 ||
        !puzzle.hints.every((hint) =>
            hint &&
            typeof hint.sound === "string" &&
            isHttpsUrl(hint.sound) &&
            typeof hint.text === "string"
        )
    ) {
        showPuzzleError("This puzzle link is missing valid puzzle details.");
        return;
    }

    if (
        puzzle.answer !== undefined &&
        (
            !puzzle.answer ||
            typeof puzzle.answer.title !== "string" ||
            typeof puzzle.answer.artist !== "string" ||
            typeof puzzle.answer.url !== "string" ||
            !isHttpsUrl(puzzle.answer.url)
        )
    ) {
        showPuzzleError("This puzzle link has invalid song details.");
        return;
    }

    titleElement.textContent = puzzle.title;
    document.title = `Musicly | ${puzzle.title}`;

    if (!puzzle.answer) {
        const notice = document.createElement("p");
        notice.className = "legacy-puzzle-notice";
        notice.textContent = "This puzzle does not have a song answer to guess.";
        contentElement.replaceChildren(notice);
        return;
    }

    startGame(puzzle);
}

function startGame(puzzle) {
    let currentHintIndex = 0;
    let gameOver = false;
    let searchController = null;
    let searchTimer;
    let activeSuggestion = -1;
    const hintPlayers = [];

    const game = document.createElement("section");
    game.className = "game";

    const revealedHints = document.createElement("div");
    revealedHints.className = "revealed-hints";

    const guessSection = document.createElement("section");
    guessSection.className = "guessing-section";
    const prompt = document.createElement("h2");
    prompt.textContent = "What song is it?";

    const form = document.createElement("form");
    form.className = "guess-form";
    form.noValidate = true;

    const autocomplete = document.createElement("div");
    autocomplete.className = "song-autocomplete";
    const input = document.createElement("input");
    input.type = "search";
    input.name = "guess";
    input.maxLength = 200;
    input.placeholder = "Type a song title or artist";
    input.autocomplete = "off";
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-label", "Your song guess");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-controls", "guess-suggestions");
    input.setAttribute("aria-expanded", "false");

    const suggestions = document.createElement("div");
    suggestions.id = "guess-suggestions";
    suggestions.className = "song-suggestions";
    suggestions.setAttribute("role", "listbox");
    suggestions.setAttribute("aria-label", "Song suggestions");
    suggestions.hidden = true;
    autocomplete.append(input, suggestions);

    const actions = document.createElement("div");
    actions.className = "game-actions";
    const submit = document.createElement("button");
    submit.type = "submit";
    submit.className = "primary-button";
    submit.textContent = "Submit guess";

    const skip = document.createElement("button");
    skip.type = "button";
    skip.className = "skip-button";
    skip.textContent = "Skip";
    actions.append(submit, skip);

    const feedback = document.createElement("p");
    feedback.className = "game-feedback";
    feedback.setAttribute("role", "status");
    feedback.setAttribute("aria-live", "polite");

    form.append(autocomplete, actions);
    guessSection.append(prompt, form, feedback);
    game.append(revealedHints, guessSection);
    contentElement.replaceChildren(game);

    function createHintCard(index) {
        const hint = puzzle.hints[index];
        const hintCard = document.createElement("article");
        hintCard.className = "puzzle-hint";
        const hintHeading = document.createElement("h2");
        hintHeading.textContent = typeof hint.instrument === "string" && hint.instrument.trim()
            ? hint.instrument
            : `Hint ${index + 1}`;
        const hintText = document.createElement("p");
        hintText.className = "hint-text";
        const hintLabel = document.createElement("strong");
        hintLabel.textContent = "Hint: ";
        hintText.append(hintLabel, document.createTextNode(hint.text));

        const audio = document.createElement("audio");
        audio.preload = "metadata";
        audio.className = "hint-audio";
        audio.src = hint.sound;

        const player = document.createElement("div");
        player.className = "audio-player";
        const playButton = document.createElement("button");
        playButton.type = "button";
        playButton.className = "play-button";
        playButton.setAttribute("aria-label", `Play hint ${index + 1} audio`);
        playButton.textContent = "Play";

        const seek = document.createElement("input");
        seek.type = "range";
        seek.min = "0";
        seek.max = "1000";
        seek.value = "0";
        seek.setAttribute("aria-label", `Seek in hint ${index + 1} audio`);

        const timeLabel = document.createElement("span");
        timeLabel.className = "audio-time";
        timeLabel.textContent = "0:00 / 0:00";

        function updateAudioTime() {
            const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
            const currentTime = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
            timeLabel.textContent = `${formatTime(currentTime)} / ${formatTime(duration)}`;
            seek.value = duration > 0 ? String(Math.round((currentTime / duration) * 1000)) : "0";
        }

        playButton.addEventListener("click", async () => {
            if (audio.paused) {
                try {
                    await audio.play();
                } catch (error) {
                    console.error("Hint audio playback failed:", error);
                    feedback.textContent = `Could not play hint ${index + 1} audio.`;
                }
            } else {
                audio.pause();
            }
        });

        audio.addEventListener("play", () => {
            playButton.textContent = "Pause";
            playButton.setAttribute("aria-label", `Pause hint ${index + 1} audio`);
        });
        audio.addEventListener("pause", () => {
            playButton.textContent = "Play";
            playButton.setAttribute("aria-label", `Play hint ${index + 1} audio`);
        });
        audio.addEventListener("timeupdate", updateAudioTime);
        audio.addEventListener("loadedmetadata", updateAudioTime);
        audio.addEventListener("durationchange", updateAudioTime);
        audio.addEventListener("ended", updateAudioTime);
        audio.addEventListener("error", () => {
            feedback.textContent = `Hint ${index + 1} audio could not be loaded.`;
        });
        seek.addEventListener("input", () => {
            if (Number.isFinite(audio.duration) && audio.duration > 0) {
                audio.currentTime = (Number(seek.value) / 1000) * audio.duration;
                updateAudioTime();
            }
        });

        player.append(playButton, seek, timeLabel);
        hintCard.append(hintHeading, hintText, audio, player);
        hintPlayers.push({ audio, playButton, seek });
        return hintCard;
    }

    function formatTime(seconds) {
        if (!Number.isFinite(seconds)) {
            return "0:00";
        }
        const wholeSeconds = Math.floor(seconds);
        return `${Math.floor(wholeSeconds / 60)}:${String(wholeSeconds % 60).padStart(2, "0")}`;
    }

    function showCurrentHint() {
        revealedHints.appendChild(createHintCard(currentHintIndex));
    }

    function disableHintPlayers() {
        hintPlayers.forEach(({ audio, playButton, seek }) => {
            audio.pause();
            playButton.disabled = true;
            seek.disabled = true;
        });
    }

    function revealAnswer(won) {
        gameOver = true;
        disableHintPlayers();
        input.disabled = true;
        submit.disabled = true;
        skip.disabled = true;
        suggestions.hidden = true;
        input.setAttribute("aria-expanded", "false");
        feedback.replaceChildren();

        const result = document.createElement("strong");
        result.textContent = won ? "Correct!" : "Game over.";
        const answerText = document.createTextNode(` The answer was "${puzzle.answer.title}" by ${puzzle.answer.artist}. `);
        const answerLink = document.createElement("a");
        answerLink.href = puzzle.answer.url;
        answerLink.target = "_blank";
        answerLink.rel = "noopener noreferrer";
        answerLink.textContent = "Open song in Apple Music";
        feedback.append(result, answerText, answerLink);
    }

    function advanceHint(message) {
        if (gameOver) {
            return;
        }
        if (currentHintIndex + 1 >= puzzle.hints.length) {
            revealAnswer(false);
            return;
        }
        currentHintIndex += 1;
        showCurrentHint();
        feedback.textContent = message;
    }

    function closeSuggestions() {
        suggestions.hidden = true;
        input.setAttribute("aria-expanded", "false");
        input.removeAttribute("aria-activedescendant");
        activeSuggestion = -1;
    }

    function setActiveSuggestion(index) {
        const options = Array.from(suggestions.children);
        if (options.length === 0) {
            return;
        }
        activeSuggestion = (index + options.length) % options.length;
        options.forEach((option, optionIndex) => {
            const active = optionIndex === activeSuggestion;
            option.setAttribute("aria-selected", String(active));
            if (active) {
                input.setAttribute("aria-activedescendant", option.id);
                option.scrollIntoView({ block: "nearest" });
            }
        });
    }

    function renderSuggestions(songs) {
        const options = document.createDocumentFragment();
        activeSuggestion = -1;
        songs.forEach((song, index) => {
            const option = document.createElement("div");
            option.id = `guess-suggestion-${index}`;
            option.className = "song-suggestion";
            option.setAttribute("role", "option");
            option.setAttribute("aria-selected", "false");
            const songTitle = document.createElement("strong");
            songTitle.textContent = song.title;
            const artist = document.createElement("span");
            artist.textContent = song.artist;
            option.append(songTitle, artist);
            option.addEventListener("pointerdown", (event) => event.preventDefault());
            option.addEventListener("click", () => {
                input.value = song.title;
                closeSuggestions();
            });
            options.appendChild(option);
        });
        suggestions.replaceChildren(options);
        suggestions.hidden = songs.length === 0;
        input.setAttribute("aria-expanded", String(!suggestions.hidden));
    }

    async function searchSongs(term) {
        if (gameOver || term.length < 2) {
            renderSuggestions([]);
            return;
        }
        if (searchController) {
            searchController.abort();
        }
        const controller = new AbortController();
        searchController = controller;

        try {
            const params = new URLSearchParams({ term, entity: "song", limit: "200" });
            const response = await fetch(`https://itunes.apple.com/search?${params}`, {
                signal: controller.signal
            });
            if (controller !== searchController) {
                return;
            }
            if (!response.ok) {
                throw new Error(`Song search failed (${response.status}).`);
            }
            const data = await response.json();
            if (controller !== searchController) {
                return;
            }
            const uniqueSongs = new Map();
            (Array.isArray(data.results) ? data.results : []).forEach((track) => {
                if (
                    !track ||
                    !Number.isInteger(track.trackId) ||
                    typeof track.trackName !== "string" ||
                    typeof track.artistName !== "string" ||
                    isAlternateVersion(track.trackName)
                ) {
                    return;
                }
                const title = canonicalSongTitle(track.trackName);
                const key = `${normalizeSongPart(title)}|${normalizeSongPart(track.artistName)}`;
                if (title && !uniqueSongs.has(key)) {
                    uniqueSongs.set(key, { title, artist: track.artistName });
                }
            });
            const songs = Array.from(uniqueSongs.values()).slice(0, 5);
            renderSuggestions(songs);
        } catch (error) {
            if (error.name !== "AbortError" && controller === searchController) {
                console.error("Song search failed:", error);
                renderSuggestions([]);
                feedback.textContent = `Song suggestions failed to load: ${error.message}`;
            }
        } finally {
            if (searchController === controller) {
                searchController = null;
            }
        }
    }

    input.addEventListener("input", () => {
        clearTimeout(searchTimer);
        if (searchController) {
            searchController.abort();
            searchController = null;
        }
        if (input.value.trim().length < 2) {
            renderSuggestions([]);
            return;
        }
        searchTimer = setTimeout(() => searchSongs(input.value.trim()), 300);
    });
    input.addEventListener("focus", () => {
        if (suggestions.children.length > 0) {
            suggestions.hidden = false;
            input.setAttribute("aria-expanded", "true");
        }
    });
    input.addEventListener("blur", () => setTimeout(closeSuggestions, 100));
    input.addEventListener("keydown", (event) => {
        if (event.key === "ArrowDown" && suggestions.children.length > 0) {
            event.preventDefault();
            setActiveSuggestion(activeSuggestion + 1);
        } else if (event.key === "ArrowUp" && suggestions.children.length > 0) {
            event.preventDefault();
            setActiveSuggestion(activeSuggestion <= 0 ? suggestions.children.length - 1 : activeSuggestion - 1);
        } else if (event.key === "Enter" && activeSuggestion >= 0) {
            event.preventDefault();
            const option = suggestions.children[activeSuggestion];
            input.value = option.querySelector("strong").textContent;
            closeSuggestions();
        } else if (event.key === "Escape") {
            closeSuggestions();
        }
    });

    form.addEventListener("submit", (event) => {
        event.preventDefault();
        if (gameOver) {
            return;
        }
        const guess = normalizeSongPart(input.value);
        if (!guess) {
            feedback.textContent = "Enter a song guess first.";
            input.focus();
            return;
        }
        if (guess === normalizeSongPart(puzzle.answer.title)) {
            revealAnswer(true);
            return;
        }
        input.value = "";
        renderSuggestions([]);
        advanceHint("Not quite. Here's the next hint.");
    });

    skip.addEventListener("click", () => {
        input.value = "";
        renderSuggestions([]);
        advanceHint("Skipped. Here's the next hint.");
    });

    showCurrentHint();
}

loadPuzzle();
