class StdDetailView {
    constructor() {
        this.stdLinkBtn = document.getElementById("stdLinkBtn")
        this.initEvents();
    }

    initEvents() {
        this.stdLinkBtn.addEventListener("click", this.fetchStdVersionLink);
    }

    async fetchStdVersionLink() {
        const url = "/tcs/dss/stdVersionLink.json";
        const requestInit = {
            method: 'GET',
            headers: {
                'Accept': 'application/json'
            }
        }
        try {
            const response = await fetch(url, requestInit)
            if (!response.ok) {
                throw new Error(`HTTP error! Status: ${response.status}`);
            }

            let fetchedUrl = await response.text();
            fetchedUrl = fetchedUrl.trim().replace(/^"|"$/g, '');
            console.log('Fetched URL:', fetchedUrl);

            if (fetchedUrl) {
                window.open(fetchedUrl, '_blank');
            }
        } catch (err) {
            console.error('Error fetching URL:', err);
        }
    }
}