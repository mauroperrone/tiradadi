# Tiradadi

Dice roller e scheda personaggio per D&D 5e, installabile come app (PWA) e utilizzabile offline.

## Funzioni
- Pool di dadi d4–d100, modificatore, notazione tipo `2d6+3`, `4d6kh3`, `4d6dl1`, `d%`
- Vantaggio / svantaggio sui d20, danni critici, statistiche 4d6 ×6, tiri rapidi, storico
- **Scheda personaggio**: prove di caratteristica, tiri salvezza, abilità, iniziativa e attacchi con i bonus calcolati
  (competenza, maestria, metà competenza) oppure scritti a mano quando la scheda ha bonus extra
- **Importazione da foto**: un modello con visione legge la scheda, anche scritta a mano, e la compila;
  si controlla e si salva. Serve la connessione e una chiave API, salvata solo sul dispositivo:
  - **Google Gemini** (predefinito, piano gratuito con limiti giornalieri): modello `gemini-3.8-flash`, max 4 foto.
    Nel piano gratuito Google può usare i dati inviati per migliorare i suoi prodotti
  - **Anthropic Claude** (più preciso, a pagamento): Sonnet 5.5 o Haiku 5.5, max 4 foto
- Import/export JSON delle schede

I dati (storico, tiri rapidi, schede, chiave API) restano nel browser del dispositivo.

## Installazione
Apri la pagina GitHub Pages del repo, poi:
- **iPhone**: Safari → Condividi → Aggiungi alla schermata Home
- **Android**: Chrome → menu ⋮ → Installa app

Aprila una volta online finché in alto compare "pronto offline".

## Aggiornare
A ogni modifica di un file dell'app alza `VERSION` in `sw.js`: alla prima apertura online il telefono
scarica la nuova versione e la usa dall'apertura successiva.
