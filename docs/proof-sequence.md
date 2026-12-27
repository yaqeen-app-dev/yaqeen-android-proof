# A proof sequence is itself an instrument

Five runs of `press=missing` on the barcode and assistant rows, five theories about labels, and the
answer was ordering: the delete row ran before them, and deleting the account signs the app out. Both
rows were pressing at the signed-out gate with the deletion receipt on screen. There was no app on
screen to press.

The rule that would have saved those five runs:

**Any row that mutates state invalidates every row after it.** Deleting an account, signing out,
changing a password, emptying a notebook - each of them changes what the next row is looking at. A
sequence of rows is not a list of independent checks; it is a script, and a script has state.

Two ways to keep it honest, and a proof should use both:

1. **Destructive rows go last.** The order is: read-only rows, then rows that write, then the row that
   ends the session or removes the account.
2. **Every row proves its starting state before it acts.** Not "I expect to be signed in" but "I can
   see the account screen, so I am signed in". A row that cannot establish its precondition reports
   `cannot tell` and says what it needed - it never proceeds and never passes.

And the corollary, which cost a night: **a row must print what is on the screen when it cannot find
what it expected.** `press=missing` is a fact about the driver; `the screen offers [...]` is a fact
about the app. The second one ends investigations.

The same rule applies to the artifact. A run that ends with fewer rows than it started with must say
so in its own file - `the driver exited 1 after writing N row(s); any row not listed is UNRUN` - because
a missing row reads as a passing row to anyone who was not there.
