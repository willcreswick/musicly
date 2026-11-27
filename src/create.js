const SUPABASE = window.supabase.createClient(
    "https://xwrdccoignhoiybtilop.supabase.co",
    "sb_publishable_hMHdLje28Ik57RKqwrD5xw_nSDwHuxq"
);

const hintsContainer = document.getElementById("hints");
const statusMessage = document.getElementById("status");
const createButton = document.getElementById("create-btn");
const searchInput = document.getElementById("song-search");
const searchStatus = document.getElementById("song-search-status");
const songSuggestions = document.getElementById("song-suggestions");
const selectedSongMessage = document.getElementById("selected-song");
let selectedSong = null;
let songSearchController = null;
let availableSongs = [];
let searchDebounce;
let activeSuggestion = -1;

function createHintRow() {
    const row = document.createElement("div");
    row.className = "inputContainer";

    const heading = document.createElement("h3");
    heading.className = "hint-heading";
    row.appendChild(heading);

    const instrumentLabel = document.createElement("label");
    instrumentLabel.className = "field-label";
    instrumentLabel.textContent = "Instrument";

    const instrumentInput = document.createElement("input");
    instrumentInput.type = "text";
    instrumentInput.className = "instrumentInput";
    instrumentInput.placeholder = "e.g. Guitar";
    instrumentInput.maxLength = 100;
    instrumentInput.required = true;
    instrumentLabel.appendChild(instrumentInput);
    row.appendChild(instrumentLabel);

    const soundLabel = document.createElement("label");
    soundLabel.className = "field-label";
    soundLabel.textContent = "Sound";

    const soundInput = document.createElement("input");
    soundInput.type = "file";
    soundInput.className = "soundUpload";
    soundInput.accept = "audio/*";
    soundInput.required = true;
    soundLabel.appendChild(soundInput);
    row.appendChild(soundLabel);

    const textLabel = document.createElement("label");
    textLabel.className = "field-label";
    textLabel.textContent = "Text hint";

    const textInput = document.createElement("input");
    textInput.type = "text";
    textInput.className = "hintInput";
    textInput.placeholder = "e.g. This song was released in ####";
    textInput.maxLength = 500;
    textInput.required = true;
    textLabel.appendChild(textInput);
    row.appendChild(textLabel);

    return row;
}

function updateHintNumbers() {
    const rows = hintsContainer.querySelectorAll(".inputContainer");
    rows.forEach((row, index) => {
        row.querySelector(".hint-heading").textContent = `Hint ${index + 1}`;
    });

    document.getElementById("remove").disabled = rows.length <= 1;
}

function formatSong(track) {
    return {
        id: track.trackId,
        title: track.trackName,
        artist: track.artistName,
        url: track.trackViewUrl
    };
}

function selectSong(song) {
    selectedSong = song;
    searchInput.value = song ? `${song.title} — ${song.artist}` : "";
    closeSongSuggestions();
    selectedSongMessage.textContent = song
        ? `Selected answer: ${song.title} — ${song.artist}`
        : "No answer song selected.";
}

function closeSongSuggestions() {
    songSuggestions.hidden = true;
    searchInput.setAttribute("aria-expanded", "false");
    searchInput.removeAttribute("aria-activedescendant");
    activeSuggestion = -1;
}

function showSongSuggestions() {
    songSuggestions.hidden = songSuggestions.children.length === 0;
    searchInput.setAttribute("aria-expanded", String(!songSuggestions.hidden));
}

function setActiveSuggestion(index) {
    const options = Array.from(songSuggestions.children);
    if (options.length === 0) {
        return;
    }

    activeSuggestion = (index + options.length) % options.length;
    options.forEach((option, optionIndex) => {
        const isActive = optionIndex === activeSuggestion;
        option.setAttribute("aria-selected", String(isActive));
        if (isActive) {
            searchInput.setAttribute("aria-activedescendant", option.id);
            option.scrollIntoView({ block: "nearest" });
        }
    });
}

function renderSongSuggestions(songs) {
    availableSongs = songs;
    activeSuggestion = -1;
    const options = document.createDocumentFragment();

    songs.forEach((song, index) => {
        const option = document.createElement("div");
        option.id = `song-suggestion-${index}`;
        option.className = "song-suggestion";
        option.setAttribute("role", "option");
        option.setAttribute("aria-selected", "false");

        const title = document.createElement("strong");
        title.textContent = song.title;
        const artist = document.createElement("span");
        artist.textContent = song.artist;
        option.append(title, artist);

        option.addEventListener("pointerdown", (event) => event.preventDefault());
        option.addEventListener("click", () => selectSong(song));
        options.appendChild(option);
    });

    songSuggestions.replaceChildren(options);
    showSongSuggestions();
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

async function searchSongs(term) {
    if (term.length < 2) {
        availableSongs = [];
        songSuggestions.replaceChildren();
        closeSongSuggestions();
        searchStatus.textContent = "";
        return;
    }

    if (songSearchController) {
        songSearchController.abort();
    }
    songSearchController = new AbortController();
    const controller = songSearchController;
    searchStatus.textContent = "Searching songs...";
    selectedSong = null;
    selectedSongMessage.textContent = "No answer song selected.";
    songSuggestions.replaceChildren();
    showSongSuggestions();

    try {
        const params = new URLSearchParams({
            term,
            entity: "song",
            limit: "200"
        });
        const response = await fetch(`https://itunes.apple.com/search?${params}`, {
            signal: controller.signal
        });
        if (controller !== songSearchController) {
            return;
        }
        if (!response.ok) {
            throw new Error(`Song search failed (${response.status}).`);
        }

        const data = await response.json();
        if (controller !== songSearchController) {
            return;
        }
        const tracks = Array.isArray(data.results)
            ? data.results.filter((track) =>
                track &&
                Number.isInteger(track.trackId) &&
                typeof track.trackName === "string" &&
                typeof track.artistName === "string" &&
                typeof track.trackViewUrl === "string" &&
                !isAlternateVersion(track.trackName)
            )
            : [];
        if (tracks.length === 0) {
            renderSongSuggestions([]);
            searchStatus.textContent = "No matching songs found. Try another search.";
            return;
        }

        const uniqueSongs = new Map();
        tracks.forEach((track) => {
            const song = formatSong(track);
            const canonicalTitle = canonicalSongTitle(song.title);
            const key = `${normalizeSongPart(canonicalTitle)}|${normalizeSongPart(song.artist)}`;
            if (canonicalTitle && !uniqueSongs.has(key)) {
                uniqueSongs.set(key, { ...song, title: canonicalTitle });
            }
        });
        const songs = Array.from(uniqueSongs.values()).slice(0, 5);

        renderSongSuggestions(songs);
        searchStatus.textContent = songs.length === 1
            ? "1 matching song found. Choose a suggestion."
            : `Showing the top ${songs.length} matching songs. Choose a suggestion.`;
    } catch (error) {
        if (error.name !== "AbortError") {
            console.error("Song search failed:", error);
            renderSongSuggestions([]);
            searchStatus.textContent = `Song search failed: ${error.message}`;
        }
    } finally {
        if (songSearchController === controller) {
            songSearchController = null;
        }
    }
}

async function uploadSound(file) {
    const extension = file.name.includes(".")
        ? file.name.split(".").pop()
        : "";
    const filename = `${crypto.randomUUID()}${extension ? `.${extension}` : ""}`;

    const { data, error } = await SUPABASE.storage
        .from("parts-audio")
        .upload(filename, file, {
            contentType: file.type,
            upsert: false
        });

    if (error) {
        throw error;
    }

    const { data: urlData } = SUPABASE.storage
        .from("parts-audio")
        .getPublicUrl(data.path);

    return urlData.publicUrl;
}

function getPuzzleFormData() {
    const titleInput = document.getElementById("puzzle-title");
    const title = titleInput.value.trim();
    if (!title) {
        throw new Error("Enter a name for your puzzle.");
    }

    if (!selectedSong) {
        throw new Error("Search for and select the song that players must guess.");
    }

    const rows = Array.from(hintsContainer.querySelectorAll(".inputContainer"));
    const hints = rows.map((row, index) => {
        const instrument = row.querySelector(".instrumentInput").value.trim();
        const sound = row.querySelector(".soundUpload").files[0];
        const text = row.querySelector(".hintInput").value.trim();
        if (!instrument) {
            throw new Error(`Enter the instrument for hint ${index + 1}.`);
        }
        if (!sound) {
            throw new Error(`Choose a sound for hint ${index + 1}.`);
        }
        if (!text) {
            throw new Error(`Enter text for hint ${index + 1}.`);
        }
        return { instrument, sound, text };
    });

    return { title, answer: selectedSong, hints };
}

async function createPuzzle() {
    statusMessage.textContent = "";

    let formData;
    try {
        formData = getPuzzleFormData();
    } catch (error) {
        statusMessage.textContent = error.message;
        return;
    }

    const newTab = window.open("about:blank", "_blank");
    if (!newTab) {
        statusMessage.textContent = "Allow pop-ups to open your puzzle in a new tab.";
        return;
    }

    createButton.disabled = true;
    statusMessage.textContent = "Uploading sounds and creating your puzzle...";

    try {
        const puzzle = {
            title: formData.title,
            answer: formData.answer,
            hints: await Promise.all(formData.hints.map(async (hint) => ({
                instrument: hint.instrument,
                sound: await uploadSound(hint.sound),
                text: hint.text
            })))
        };
        const puzzleData = btoa(encodeURIComponent(JSON.stringify(puzzle)));
        const puzzleUrl = new URL(`index.html?puzzle=${puzzleData}`, window.location.href);

        newTab.opener = null;
        newTab.location.replace(puzzleUrl.href);
        statusMessage.textContent = "Your puzzle is ready in the new tab.";
    } catch (error) {
        newTab.close();
        console.error("Puzzle creation failed:", error);
        statusMessage.textContent = `Puzzle creation failed: ${error.message}`;
    } finally {
        createButton.disabled = false;
    }
}

document.getElementById("add").addEventListener("click", () => {
    hintsContainer.appendChild(createHintRow(hintsContainer.children.length + 1));
    updateHintNumbers();
});

document.getElementById("remove").addEventListener("click", () => {
    if (hintsContainer.children.length > 1) {
        hintsContainer.lastElementChild.remove();
        updateHintNumbers();
    }
});

createButton.addEventListener("click", createPuzzle);
searchInput.addEventListener("input", () => {
    selectedSong = null;
    selectedSongMessage.textContent = "No answer song selected.";
    clearTimeout(searchDebounce);
    const term = searchInput.value.trim();
    if (songSearchController) {
        songSearchController.abort();
    }
    songSuggestions.replaceChildren();
    closeSongSuggestions();
    if (term.length < 2) {
        searchStatus.textContent = term ? "Type at least 2 characters to search." : "";
        return;
    }

    searchStatus.textContent = "Searching songs...";
    searchDebounce = setTimeout(() => searchSongs(term), 300);
});
searchInput.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" && songSuggestions.children.length > 0) {
        event.preventDefault();
        setActiveSuggestion(activeSuggestion + 1);
    } else if (event.key === "ArrowUp" && songSuggestions.children.length > 0) {
        event.preventDefault();
        setActiveSuggestion(activeSuggestion <= 0 ? songSuggestions.children.length - 1 : activeSuggestion - 1);
    } else if (event.key === "Enter" && activeSuggestion >= 0) {
        event.preventDefault();
        selectSong(availableSongs[activeSuggestion]);
    } else if (event.key === "Escape") {
        closeSongSuggestions();
    }
});
searchInput.addEventListener("focus", showSongSuggestions);
searchInput.addEventListener("blur", () => {
    setTimeout(closeSongSuggestions, 100);
});
hintsContainer.appendChild(createHintRow());
updateHintNumbers();
