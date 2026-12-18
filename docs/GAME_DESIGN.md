# CITY EMPIRE — Game Design v1
Mobile-first property strategy game for up to four players. India and World each have independent 40-space boards. Virtual currency only; no real-money wagering.

## Turn loop
Server generates two dice; player moves; passing START grants 200 CE; rent, tax or card effects resolve; player may buy property, build a business or use a card; end turn charges business maintenance and advances the turn.

## Economy
Starting cash: 15,000 CE. Initial city prices are balancing placeholders. Development rent multipliers: 1x, 2x, 4x, 7x and 10x. Business types: hotel, mall, factory, airport, port, hospital and entertainment. Card inventory maximum: three. Net worth includes cash and developed property value.

## Implemented systems
Rooms wait for at least two participants before accepting game actions. Online rooms support up to four human and AI participants, with persisted room chat and emoji reactions. AI opponents use Easy, Medium and Hard strategies; the server runs their turns and resolves their purchases, development and debts. Auctions have a round-based bidding window and optional auction-card discount. Trading, loans (up to 10,000 CE), 5% round-based loan interest, mortgages, debt settlement, maintenance arrears and bankruptcy are server-authoritative. Quick (10 rounds), Classic (25 rounds) and Empire (50 rounds) matches end with net-worth standings. Completed human matches update wins, games played and ELO-style ratings; the lobby shows a global leaderboard and recent match history. First-match, first-win, empire-builder, property-collector and debt-free achievements are awarded to human players. Action cards are held (maximum three) and their effects activate when played.

## Remaining systems
True offline local pass-and-play, native Android/Expo client, Hindi/English localization, reconnect grace and presence, friends lists and private messaging, cosmetics remain to be implemented. AI difficulty changes strategy rather than granting extra currency.

## Fairness
Server owns dice, turn order, cash, ownership and card effects. Never trust client-submitted dice or balances.