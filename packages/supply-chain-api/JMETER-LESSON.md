[← Back to overview](README.md)

# Build a JMeter Plan Yourself

This lesson builds a smaller copy of [jmeter/supply-chain.jmx](jmeter/supply-chain.jmx) by hand in the JMeter window: create a purchase order, receive it, send the same shipping notice again, and check each answer. It takes about 30 minutes. Each step adds one idea, and each idea is explained in one or two sentences first.

## Words First

| Word | Plain meaning |
|---|---|
| **Test plan** | The whole file. Everything else sits inside it, like folders in a folder |
| **Thread** | One pretend user. 5 threads means 5 users working at the same time |
| **Thread group** | A team of pretend users who all follow the same steps |
| **Loop** | How many times each user repeats the steps |
| **Sampler** | One request, such as "POST /purchase-orders". Each one becomes a row in the results |
| **Assertion** | A check on an answer. If it fails, that row is marked as an error |
| **Correlation** | Taking a value out of one answer (like a new order id) and putting it into the next request |
| **Parameterization** | Reading test data from a file (CSV) so each loop uses a different row |
| **Listener** | A window that shows results while you watch. Not needed when running from the command line |

## 0. Get Ready (5 minutes)

1. **Get JMeter.** Download `apache-jmeter-5.6.3.zip` from the [Apache JMeter download page](https://jmeter.apache.org/download_jmeter.cgi) and unzip it to a folder you'll keep, for example `D:\Tools\apache-jmeter-5.6.3`. There's no installer. Java 8 or later must be installed (`java -version` shows it).
2. **Start the API.** In a terminal:
   ```bash
   cd packages/supply-chain-api
   npm start            # supply-chain-api on http://127.0.0.1:3300
   ```
   Leave this terminal open.
3. **Open JMeter.** Double-click `bin\jmeter.bat`. A window opens with an empty **Test Plan** on the left.
4. **Save straight away.** Use File > Save As and save the plan as `my-plan.jmx` in `packages/supply-chain-api/jmeter/`, so it sits next to `orders.csv`.

## 1. A Thread Group (the pretend users)

Right-click **Test Plan** > Add > Threads (Users) > **Thread Group**.

| Field | Type | Why |
|---|---|---|
| Name | `Buy and receive` | So the results say what this team does |
| Number of Threads (users) | `3` | Three people at once |
| Ramp-up period (seconds) | `1` | Start all three within 1 second |
| Loop Count | `2` | Each person does the steps twice |

That makes 3 × 2 = 6 rounds in total.

## 2. Where the Requests Go (do this once, not on every request)

Right-click **Buy and receive** > Add > Config Element > **HTTP Request Defaults**. Set Protocol `http`, Server Name `127.0.0.1`, Port `3300`.

Right-click **Buy and receive** > Add > Config Element > **HTTP Header Manager**. Click Add, then set Name `Content-Type` and Value `application/json`. Without it the API won't read the bodies as JSON.

## 3. Test Data from a CSV File (parameterization)

Right-click **Buy and receive** > Add > Config Element > **CSV Data Set Config**.

| Field | Type |
|---|---|
| Filename | `orders.csv` |
| Variable Names | leave empty: the first line of the file (`sku,orderQty,shipQty`) names them |
| Recycle on EOF? | `True` |
| Sharing mode | `All threads` |

Each round now has `${sku}` and `${orderQty}` filled from the next row. The first round gets `BOLT-M8` and `20`, the next gets `WASHER-M8` and `10`, and so on.

Then right-click **Buy and receive** > Add > Config Element > **Counter**. Set Start `1`, Increment `1`, Exported Variable Name `noticeNo`. Leave "Track counter independently for each user" unticked. Every round now gets its own notice number: `ASN-${noticeNo}`.

## 4. The First Request

Right-click **Buy and receive** > Add > Sampler > **HTTP Request**.

- Name: `1 Create purchase order`
- Method: `POST`, Path: `/purchase-orders`
- Body Data tab:
  ```json
  {"supplier": "SUP-100 Example Fasteners", "lines": [{"sku": "${sku}", "qty": ${orderQty}}]}
  ```

**Check the answer (assertion).** Right-click the request > Add > Assertions > **Response Assertion**. Set Field to Test to `Response Code`, Pattern Matching Rules to `Equals`, click Add, and type `201`.

**Keep the new id (correlation).** The answer looks like `{"id": "PO-1001", ...}`. Right-click the request > Add > Post Processors > **JSON Extractor**. Set Names of created variables to `poId`, JSON Path expressions to `$.id`, Match No. to `1`, and Default Values to `NOT_FOUND`. From here on, `${poId}` is the id this round just made.

## 5. Watch It Run

Right-click **Test Plan** > Add > Listener > **View Results Tree**. Click the green Start arrow. Every request appears in the tree. A green shield means it passed; click one to see the request and the answer. Each `PO-…` id should be different.

If a row is red, read the Response data tab: it is usually a typo in the body or the path.

## 6. Receive the Goods, Using the Saved Id

Add another **HTTP Request** under **Buy and receive**, below the first:

- Name: `2 Receive against the shipping notice`
- Method `POST`, Path `/purchase-orders/${poId}/receipts`
- Body:
  ```json
  {"notice": "ASN-${noticeNo}", "lines": [{"sku": "${sku}", "qty": ${orderQty}}]}
  ```
- A Response Assertion: Response Code equals `201`.

Run it. The path now holds a real id, such as `/purchase-orders/PO-1003/receipts`: that's correlation working.

## 7. Send the Same Notice Again (the duplicate example)

Right-click request 2 > **Duplicate**, then rename the copy `3 Same notice again`. Keep the same body, because that's the whole point. Change its Response Assertion to `200`, since a repeat should get the first answer back, not create a new receipt.

Add a second check on the answer itself: right-click request 3 > Add > Assertions > **JSON Assertion**. Set Assert JSON Path exists to `$.duplicate`, tick Additionally assert value, and set Expected Value to `true`.

Run it. All three requests should be green in every round.

## 8. See It Catch the Bug

Stop the API (Ctrl+C in its terminal) and start it with the duplicate-notice rule switched off:

```bash
SUPPLY_BUGS=duplicate-notice npm start      # in PowerShell: $env:SUPPLY_BUGS='duplicate-notice'; npm start
```

Run the plan again. Request 3 is red in every round: the API counted the same notice twice, and your assertion caught it. Stop the API and start it normally again.

## 9. Run It Without the Window (how CI runs it)

Save, then close JMeter. From `packages/supply-chain-api/jmeter`:

```bash
D:\Tools\apache-jmeter-5.6.3\bin\jmeter.bat -n -t my-plan.jmx -l my-results.jtl
```

`-n` means no window, `-t` names the plan, and `-l` names the results file. The last line shows `Err: 0 (0.00%)`. The full plan in this package adds the shipping steps, a 20-buyer rush for the last unit, and limits that fail the build. `npm run perf:jmeter` runs it.

## Say It Aloud

- "A thread group is a team of pretend users; threads are how many, loops are how many times each."
- "I don't hard-code the order id. A JSON Extractor saves it from the answer and the next request uses it. That's correlation."
- "Test data comes from a CSV file, one row per round, so the same plan covers different items."
- "Each request has an assertion. Without one, JMeter only checks that the server answered, not that the answer was right."
- "When a 409 is the correct answer, I tick Ignore Status, or JMeter counts it as an error."
- "For a race, a Synchronizing Timer holds all users and lets them go at once. Then one check afterwards proves only one of them won."
- "In CI the plan runs without the window, and a small script fails the build on any error or a slow p95."

## When You've Built It

Delete `my-plan.jmx` and `my-results.jtl`, or keep them out of git. The package's tests check only `supply-chain.jmx`.
