# Library Assistant question tests

Generated from the successful Node test run of `server/assistant-conversation.test.js` and `server/assistant-responses.test.js`. Language rows check the expected intent and, where specified, entities. Response rows check the expected response kind and message against controlled fixtures. These are not live booking transactions.

| Test | Question | Expected | Result |
|---|---|---|---|
| language | Hello | chat | Pass |
| language | Hi! | chat | Pass |
| language | Good morning | chat | Pass |
| language | Thank you | chat | Pass |
| language | Can you help me? | help | Pass |
| language | What can you do? | help | Pass |
| language | How does SeatSpace work? | help | Pass |
| language | I am confused about choosing a seat | help | Pass |
| language | How do I book a seat? | help | Pass |
| language | I don't understand how to book | help | Pass |
| language | How can I cancel my booking? | help | Pass |
| language | Why is my booking not working? | help | Pass |
| language | What happens if I miss my booking? | help | Pass |
| language | How do I check in? | help | Pass |
| language | How do I switch floors? | help | Pass |
| language | How do I reach a booked seat? | help | Pass |
| language | Show my current booking | bookings | Pass |
| language | Show my bookings | bookings | Pass |
| language | Cancel my booking | cancel | Pass |
| language | Navigate to my booked seat | navigate | Pass |
| language | Take me to my booked seat | navigate | Pass |
| language | Which seats are available? | search | Pass |
| language | Are there 5 seats available on the third floor? | search | Pass |
| language | Find an available seat near the entrance | search | Pass |
| language | Show me available seats on the fourth floor | search | Pass |
| language | Which tables have the most available seats? | search | Pass |
| language | Is seat T5-S3 available? | search | Pass |
| language | Find 4 seats together | search | Pass |
| language | I need 8 seats at one table | search | Pass |
| language | Find a table with 6 consecutive available seats | search | Pass |
| language | Can my group of 5 people sit together? | search | Pass |
| language | Find a table for 8 | search | Pass |
| language | need 5 ppl together | search | Pass |
| language | any seats in 3rd? | search | Pass |
| language | where can i sit | search | Pass |
| language | show free places | search | Pass |
| language | 8 seats one table | search | Pass |
| language | Find availble seats on floor 4 | search | Pass |
| language | Show booked seats | status | Pass |
| language | Show all currently booked seats | status | Pass |
| language | Which seats are booked on the third floor? | status | Pass |
| language | Show booked seats on the fourth floor | status | Pass |
| language | Which tables have booked seats? | status | Pass |
| language | How many seats are booked right now? | status | Pass |
| language | Is T5-S3 booked? | status | Pass |
| language | Show booked seats on both floors | status | Pass |
| language | Show available and booked seats separately | status | Pass |
| language | Which seats are not available? | status | Pass |
| language | Show occupied seats | status | Pass |
| language | Show seats under maintenance | status | Pass |
| language | Book T11 seat 5 | book | Pass |
| language | Can I book it? | book | Pass |
| language | Book the second one | book | Pass |
| language | Show me the second one | search | Pass |
| language | Show this one | search | Pass |
| language | Which table has the most? | search | Pass |
| language | Show more options | search | Pass |
| language | Where is table T12? | locate | Pass |
| language | Where is the fourth floor entrance? | info | Pass |
| language | How many floors are available? | info | Pass |
| language | How many seats are there? | info | Pass |
| language | How many tables on each floor? | info | Pass |
| language | Which floor has more seats? | info | Pass |
| language | What facilities are available? | info | Pass |
| language | Where are outdoor seating areas? | info | Pass |
| language | Find a seat away from the entrance | search | Pass |
| language | Find seats near a monitor | search | Pass |
| language | Find seats near charging sockets | search | Pass |
| language | Add six seats to T11 | admin | Pass |
| language | Move T8 to the fourth floor | admin | Pass |
| language | Deactivate seat S4 from T11 | admin | Pass |
| language | Find 20 seats on floor 5 | search | Pass |
| language | Find 0 seats | search | Pass |
| language | Find 101 seats | search | Pass |
| language | What is photosynthesis? | chat | Pass |
| language | Tell me a joke | chat | Pass |
| language | That one | search | Pass |
| language | Where is my booked seat? | navigate | Pass |
| language | Can I book another seat? | help | Pass |
| response | Hello | text | Pass |
| response | Hi | text | Pass |
| response | Good morning | text | Pass |
| response | Thanks | text | Pass |
| response | What can you do? | text | Pass |
| response | How do I book a seat? | text | Pass |
| response | How can I cancel my booking? | text | Pass |
| response | Why is my booking not working? | text | Pass |
| response | What happens if I miss my booking? | text | Pass |
| response | How do I switch floors? | text | Pass |
| response | How do I reach a booked seat? | text | Pass |
| response | Can I book another seat? | text | Pass |
| response | Find 8 seats at one table | table-search | Pass |
| response | Find 10 seats together | table-search | Pass |
| response | Find 8 seats on floor 3 | table-search | Pass |
| response | Find 8 seats on floor 4 | table-search | Pass |
| response | Find 4 seats together on floor 4 | table-search | Pass |
| response | Need 5 ppl together | table-search | Pass |
| response | Any table for 6? | table-search | Pass |
| response | Find 7 consecutive seats | table-search | Pass |
| response | Find 9 consecutive seats | table-search | Pass |
| response | Which table has the most available seats? | table-search | Pass |
| response | Find 30 seats together | table-search | Pass |
| response | Find 0 seats | clarify | Pass |
| response | Find seats on floor 5 | clarify | Pass |
| response | Find seats near charging sockets | clarify | Pass |
| response | Find seats near a window | clarify | Pass |
| response | Find seats on the third floor | seats | Pass |
| response | Any seats in 4th? | seats | Pass |
| response | Show free places | seats | Pass |
| response | Find availble seats on floor 3 | seats | Pass |
| response | Where can I sit? | seats | Pass |
| response | Show booked seats | status | Pass |
| response | Show booked seats on floor 4 | status | Pass |
| response | Show occupied seats | status | Pass |
| response | Show seats under maintenance | status | Pass |
| response | Which seats are unavailable? | status | Pass |
| response | Show available and booked seats separately | status | Pass |
| response | Which tables have booked seats? | status | Pass |
| response | How many seats are booked right now? | status | Pass |
| response | Is T5-S3 booked on floor 3? | status | Pass |
| response | Is T6-S8 available on floor 3? | status | Pass |
| response | Is T5-S99 booked? | status | Pass |
| response | Show my current booking | bookings | Pass |
| response | Cancel my booking | cancel | Pass |
| response | Where is my booked seat? | navigate | Pass |
| response | Navigate to my booked seat | navigate | Pass |
| response | Book T5 seat 3 on floor 3 | book | Pass |
| response | Book T6 seat 8 on floor 3 | clarify | Pass |
| response | Book T5 seat 3 | clarify | Pass |
| response | Book a seat | clarify | Pass |
| response | Where is table T5? | locate | Pass |
| response | How many floors are available? | text | Pass |
| response | How many seats are on floor 3? | text | Pass |
| response | Which floor has more seats? | text | Pass |
| response | Where is the fourth floor entrance? | entrances | Pass |
| response | What facilities are available? | text | Pass |
| response | Show this one | clarify | Pass |
| response | What is photosynthesis? | text | Pass |
| response | Add six seats to T11 | forbidden | Pass |
| response | Move T8 to floor 4 | forbidden | Pass |
| response | Deactivate seat S4 from T11 | forbidden | Pass |

Additional tests cover context resolution, privacy, model failure and validation, database errors, and server authorization. The separate read-only PostgreSQL checks and their limitations are described in [Library Assistant](LIBRARY_ASSISTANT.md).
