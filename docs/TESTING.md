# Testing Guide

## Prerequisites

- All services are running via `docker compose up --build`
- All 4 services are healthy: elasticsearch, redis, backend (`localhost:8000`), frontend (`localhost:5173`)

---

## Step 1: Seed the Dataset

From the project root directory:

```bash
cd tools && pip install requests && python seed_dataset.py
```

This uploads `dataset/5th_enf_report_2023_2024.pdf` to the backend, which extracts the text,
chunks it, generates embeddings, and indexes everything into Elasticsearch and Redis.

**Expected output:**

```
Seeding 1 files -> http://localhost:8000/api
- 5th_enf_report_2023_2024.pdf doc_id=<uuid> chunks=<number>
Done.
```

---

## Step 1b: Verify Data in Elasticsearch (Kibana) and Redis (RedisStack)

After running `seed_dataset.py`, verify the chunks were indexed correctly.

### Elasticsearch — via Kibana (`http://localhost:5601`)

**Before seeding:**

1. Open Kibana → **Dev Tools** (left sidebar → Management → Dev Tools)
2. Run:
   ```
   GET /docqa_chunks/_count
   ```

   - Expected: `"count": 0` or index not found error

**After seeding:**

1. Check total chunk count:

   ```
   GET /docqa_chunks/_count
   ```

   - Expected: `"count": <number>` matching the `chunks=<number>` from seed output

2. View sample chunks:

   ```
   GET /docqa_chunks/_search?size=3
   ```

   - Expected: documents with `doc_id`, `chunk_id`, `ord`, and `text` fields

3. Search for a specific term:
   ```
   GET /docqa_chunks/_search
   {
     "query": {
       "match": {
         "text": "enforcement"
       }
     }
   }
   ```

   - Expected: chunks containing "enforcement" with BM25 scores

### Redis — via RedisStack UI (`http://localhost:8001`)

**Before seeding:**

1. Open RedisStack → **Browse**
2. Search for keys matching `docqa:chunk:*`
   - Expected: no keys found

**After seeding:**

1. **Check keys exist:**
   - Search for `docqa:chunk:*` in the Browse tab
   - Expected: multiple hash keys like `docqa:chunk:<doc_id>:<chunk_id>`

2. **Inspect a key:**
   - Click on any `docqa:chunk:*` key
   - Expected: a hash with fields: `doc_id`, `chunk_id`, `text`, `embedding`

3. **Check the search index:**
   - Go to **Search** tab or use the CLI:
     ```
     FT.INFO idx:docqa_chunks
     ```
   - Expected: index exists with `num_docs` matching the chunk count

4. **Test a KNN query via CLI (optional):**
   - In the RedisStack CLI tab, run:
     ```
     FT.SEARCH idx:docqa_chunks "*" LIMIT 0 3
     ```
   - Expected: returns 3 chunk documents with their fields

---

## Step 2: Test Upload & Ingest (Upload Tab)

Open `http://localhost:5173` and go to the **Upload & Ingest** tab.

| Test case                   | Action                              | Expected result                       |
| --------------------------- | ----------------------------------- | ------------------------------------- |
| Upload a `.txt` file        | Select a plain text file and upload | Success message with `doc_id`         |
| Upload a `.pdf` file        | Select a PDF file and upload        | Success message with `doc_id`         |
| Upload a file > 5 MB        | Select a large file and upload      | Error: "File too large (max 5MB)"     |
| Ingest an uploaded document | Click "Ingest" on an uploaded doc   | Success message with `chunks_indexed` |

---

## Step 3: Test Search (Search Tab)

Go to the **Search** tab. Use queries related to the seeded enforcement report.

### 3a. Keyword mode

- Set mode to **keyword**
- Search: `enforcement actions`
- **Expected:** Results ranked by BM25 (exact term matching). Documents containing the exact
  words "enforcement" and "actions" should rank highest.

### 3b. Semantic mode

- Set mode to **semantic**
- Search: `penalties for financial misconduct`
- **Expected:** Results ranked by vector cosine similarity. Should return relevant chunks even
  if they don't contain the exact words "penalties" or "misconduct".

### 3c. Hybrid mode

- Set mode to **hybrid**
- Search: `enforcement actions`
- **Expected:** Results from both keyword and semantic search, merged using Reciprocal Rank
  Fusion (RRF). Chunks that rank highly in both systems should appear at the top.

### 3d. Compare across modes

- Run the same query in all 3 modes and compare:
  - Do the top results differ between modes?
  - Does hybrid mode surface results that neither keyword nor semantic alone would prioritize?

---

## Step 4: Test Ask (Ask Tab)

Go to the **Ask** tab.

### 4a. Basic question

- Ask: `What enforcement actions were taken?`
- **Expected:** An answer text summarizing relevant information from the document, with
  citations listed below.

### 4b. Check citations

- Click on a citation to expand it
- **Expected:** The chunk text is shown, with doc_id and chunk_id visible in the header.
  The accordion should toggle open/closed on click.

### 4c. Compare modes

- Ask the same question in all 3 modes (keyword, semantic, hybrid)
- Compare the answers and citations — hybrid should generally give the best results.

---

## Step 5: Validate with Evaluation Questions

The file `dataset/eval_questions.json` contains 12 question-answer pairs from the enforcement
report. Use these as ground truth to test retrieval quality across all 3 modes.

For each question, enter it in the **Ask** tab and record the answer for each mode (keyword,
semantic, hybrid). Compare against the expected answer to assess quality.

### Q1: What is the mission of the MAS enforcement regime?

**Expected answer:** To administer an enforcement regime that delivers effective, fair and swift outcomes, in order to deter misconduct, protect consumers, and maintain investor confidence. _(page_id:5)_

| Mode     | App answer                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Match? |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Keyword  | areas such as cryptocurrency -related surveillance and investigation, through overseas attachments and study exchanges . 4MAS’ ENFORCEMENT PRINCIPLES Vision Mission Enforcement Approach 5Our Approach To safeguard Singapore as a trusted international financial centre, with sound financial institutions and efficient markets. Vision Mission To administer an enforcement regime that delivers effective, fair and swift outcomes, in order to deter miscon… |        |
| Semantic | TION MAS collaborates closely with international regulators and enforcement agencies to combat cross -border misconduct. 25 MAS rendered assistance in 92 IOSCO requests from 24 international regulators and sent 11 IOSCO requests to 8 international regulatorsINTERNATIONAL COOPERATION How is MAS involved? MAS is committed to rendering assistance, to the extent legally permissible, to our foreign counterparts under the IOSCO MMoU and EMMoU . MAS had… |        |
| Hybrid   | TION MAS collaborates closely with international regulators and enforcement agencies to combat cross -border misconduct. 25 MAS rendered assistance in 92 IOSCO requests from 24 international regulators and sent 11 IOSCO requests to 8 international regulatorsINTERNATIONAL COOPERATION How is MAS involved? MAS is committed to rendering assistance, to the extent legally permissible, to our foreign counterparts under the IOSCO MMoU and EMMoU . MAS had… |        |

### Q2: Which bill recently enhanced MAS' ability to gather evidence and share it with partner agencies?

**Expected answer:** The Financial Institutions (Miscellaneous Amendments) Bill. _(page_id:3)_

| Mode     | App answer                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Match? |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Keyword  | es012023/2024 Achievements02Key Areas of Focus03 Major Ongoing Cases04International Cooperation05Looking Ahead06CONTENTS Peggy Pao -Keerthi Pei Yu Executive Director Enforcement DepartmentOPENING MESSAGE Even as we strengthen our ability to tackle new or emerging types of misconduct, pursuing manipulative conduct in the securities markets remains one of our evergreen priorities . The increase from the previous report in average time taken for cri… |        |
| Semantic | es012023/2024 Achievements02Key Areas of Focus03 Major Ongoing Cases04International Cooperation05Looking Ahead06CONTENTS Peggy Pao -Keerthi Pei Yu Executive Director Enforcement DepartmentOPENING MESSAGE Even as we strengthen our ability to tackle new or emerging types of misconduct, pursuing manipulative conduct in the securities markets remains one of our evergreen priorities . The increase from the previous report in average time taken for cri… |        |
| Hybrid   | es012023/2024 Achievements02Key Areas of Focus03 Major Ongoing Cases04International Cooperation05Looking Ahead06CONTENTS Peggy Pao -Keerthi Pei Yu Executive Director Enforcement DepartmentOPENING MESSAGE Even as we strengthen our ability to tackle new or emerging types of misconduct, pursuing manipulative conduct in the securities markets remains one of our evergreen priorities . The increase from the previous report in average time taken for cri… |        |

### Q3: How many criminal convictions were recorded between 1 July 2023 and 31 December 2024?

**Expected answer:** There were 33 criminal convictions. _(page_id:7)_

| Mode     | App answer                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Match? |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Keyword  | 163 cases opened during the reporting periodREVIEWS AND INVESTIGATIONS Reporting Period: 1 July 2023 to 31 December 2024 9Average Time Taken*AVERAGE TIME TAKEN FOR MAS’ REVIEWS AND INVESTIGATIONS Criminal Prosecutions35 months Civil Penalties34 months Other Actions12 months Referrals to External Agencies2 months Average Across All Concluded Cases13 months * Average time taken refers to the period between the date a case was opened for review and … |        |
| Semantic | 163 cases opened during the reporting periodREVIEWS AND INVESTIGATIONS Reporting Period: 1 July 2023 to 31 December 2024 9Average Time Taken*AVERAGE TIME TAKEN FOR MAS’ REVIEWS AND INVESTIGATIONS Criminal Prosecutions35 months Civil Penalties34 months Other Actions12 months Referrals to External Agencies2 months Average Across All Concluded Cases13 months * Average time taken refers to the period between the date a case was opened for review and … |        |
| Hybrid   | 163 cases opened during the reporting periodREVIEWS AND INVESTIGATIONS Reporting Period: 1 July 2023 to 31 December 2024 9Average Time Taken*AVERAGE TIME TAKEN FOR MAS’ REVIEWS AND INVESTIGATIONS Criminal Prosecutions35 months Civil Penalties34 months Other Actions12 months Referrals to External Agencies2 months Average Across All Concluded Cases13 months * Average time taken refers to the period between the date a case was opened for review and … |        |

### Q4: What was the total value of civil penalties imposed during the reporting period?

**Expected answer:** $7.16 million. _(page_id:7)_

| Mode     | App answer                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Match? |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Keyword  | 163 cases opened during the reporting periodREVIEWS AND INVESTIGATIONS Reporting Period: 1 July 2023 to 31 December 2024 9Average Time Taken*AVERAGE TIME TAKEN FOR MAS’ REVIEWS AND INVESTIGATIONS Criminal Prosecutions35 months Civil Penalties34 months Other Actions12 months Referrals to External Agencies2 months Average Across All Concluded Cases13 months * Average time taken refers to the period between the date a case was opened for review and … |        |
| Semantic | breaches of MAS -administered Acts, Regulations and Notices* for the Reporting Period of 1 July 2023 to 31 December 2024 8Type of cases* Number of cases Insider trading** 41 False trading** 17 Deception / Fraud under the Securities and Futures Act** 5 Disclosure -related breaches** 19 Breach of requirements for offer documents** 3 Carrying on regulated activities without licence ** 19 Mis-selling of financial products 0 Breach of business conduct… |        |
| Hybrid   | breaches of MAS -administered Acts, Regulations and Notices* for the Reporting Period of 1 July 2023 to 31 December 2024 8Type of cases* Number of cases Insider trading** 41 False trading** 17 Deception / Fraud under the Securities and Futures Act** 5 Disclosure -related breaches** 19 Breach of requirements for offer documents** 3 Carrying on regulated activities without licence ** 19 Mis-selling of financial products 0 Breach of business conduct… |        |

### Q5: What is the average time taken for criminal prosecutions to be concluded?

**Expected answer:** 35 months. _(page_id:9)_

| Mode     | App answer                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Match? |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Keyword  | 163 cases opened during the reporting periodREVIEWS AND INVESTIGATIONS Reporting Period: 1 July 2023 to 31 December 2024 9Average Time Taken*AVERAGE TIME TAKEN FOR MAS’ REVIEWS AND INVESTIGATIONS Criminal Prosecutions35 months Civil Penalties34 months Other Actions12 months Referrals to External Agencies2 months Average Across All Concluded Cases13 months * Average time taken refers to the period between the date a case was opened for review and … |        |
| Semantic | 163 cases opened during the reporting periodREVIEWS AND INVESTIGATIONS Reporting Period: 1 July 2023 to 31 December 2024 9Average Time Taken*AVERAGE TIME TAKEN FOR MAS’ REVIEWS AND INVESTIGATIONS Criminal Prosecutions35 months Civil Penalties34 months Other Actions12 months Referrals to External Agencies2 months Average Across All Concluded Cases13 months * Average time taken refers to the period between the date a case was opened for review and … |        |
| Hybrid   | 163 cases opened during the reporting periodREVIEWS AND INVESTIGATIONS Reporting Period: 1 July 2023 to 31 December 2024 9Average Time Taken*AVERAGE TIME TAKEN FOR MAS’ REVIEWS AND INVESTIGATIONS Criminal Prosecutions35 months Civil Penalties34 months Other Actions12 months Referrals to External Agencies2 months Average Across All Concluded Cases13 months * Average time taken refers to the period between the date a case was opened for review and … |        |

### Q6: What was the primary offense that triggered the highest number of new cases (41) during the reporting period?

**Expected answer:** Insider trading. _(page_id:8)_

| Mode     | App answer                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Match? |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Keyword  | breaches of MAS -administered Acts, Regulations and Notices* for the Reporting Period of 1 July 2023 to 31 December 2024 8Type of cases* Number of cases Insider trading** 41 False trading** 17 Deception / Fraud under the Securities and Futures Act** 5 Disclosure -related breaches** 19 Breach of requirements for offer documents** 3 Carrying on regulated activities without licence ** 19 Mis-selling of financial products 0 Breach of business conduct… |        |
| Semantic | breaches of MAS -administered Acts, Regulations and Notices* for the Reporting Period of 1 July 2023 to 31 December 2024 8Type of cases* Number of cases Insider trading** 41 False trading** 17 Deception / Fraud under the Securities and Futures Act** 5 Disclosure -related breaches** 19 Breach of requirements for offer documents** 3 Carrying on regulated activities without licence ** 19 Mis-selling of financial products 0 Breach of business conduct… |        |
| Hybrid   | breaches of MAS -administered Acts, Regulations and Notices* for the Reporting Period of 1 July 2023 to 31 December 2024 8Type of cases* Number of cases Insider trading** 41 False trading** 17 Deception / Fraud under the Securities and Futures Act** 5 Disclosure -related breaches** 19 Breach of requirements for offer documents** 3 Carrying on regulated activities without licence ** 19 Mis-selling of financial products 0 Breach of business conduct… |        |

### Q7: What was the specific misconduct in the 'Pump and Dump' case involving Mr. Oon Yun Cong?

**Expected answer:** He made false statements on 10 occasions in Telegram chat groups to induce others to purchase shares, including overstating his target sell price and claiming he had purchased shares when he had not. _(page_id:13)_

| Mode     | App answer                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Match? |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Keyword  | eferring appropriate accounting -related corporate disclosure cases to each other . Leveraging on OSINT and Intelligence 13“Pump and Dump” schemes via social media have potentially wide reach and can be challenging to investigate . The Singapore authorities have issued several warnings about trading based on advice in online platforms . In this case, between 30 April and 23 November 2020 , Mr Oon Yun Cong (Mr Oon ) made false statements on 10 occ… |        |
| Semantic | eferring appropriate accounting -related corporate disclosure cases to each other . Leveraging on OSINT and Intelligence 13“Pump and Dump” schemes via social media have potentially wide reach and can be challenging to investigate . The Singapore authorities have issued several warnings about trading based on advice in online platforms . In this case, between 30 April and 23 November 2020 , Mr Oon Yun Cong (Mr Oon ) made false statements on 10 occ… |        |
| Hybrid   | eferring appropriate accounting -related corporate disclosure cases to each other . Leveraging on OSINT and Intelligence 13“Pump and Dump” schemes via social media have potentially wide reach and can be challenging to investigate . The Singapore authorities have issued several warnings about trading based on advice in online platforms . In this case, between 30 April and 23 November 2020 , Mr Oon Yun Cong (Mr Oon ) made false statements on 10 occ… |        |

### Q8: How much was Swiss-Asia Financial Services Pte. Ltd. (SAFS) fined for AML/CFT breaches?

**Expected answer:** MAS imposed a composition penalty of S$2.5 million. _(page_id:19)_

| Mode     | App answer                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Match? |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Keyword  | to abuse Singapore’s financial system for illicit purposes. KEY AREA OF FOCUS Money Laundering -Related Control Breaches 19MAS imposed a composition penalty of S$2.5m on SAFS . SAFS’ CEO, Mr Oliver Pascal Mivelaz and its COO, Mr Steve Knabl were reprimanded for failing to ensure that SAFS complied with MAS’ AML/CFT requirements . SAFS experienced significant business growth but its AML/CFT controls did not keep pace with the growth and were inade… |        |
| Semantic | to abuse Singapore’s financial system for illicit purposes. KEY AREA OF FOCUS Money Laundering -Related Control Breaches 19MAS imposed a composition penalty of S$2.5m on SAFS . SAFS’ CEO, Mr Oliver Pascal Mivelaz and its COO, Mr Steve Knabl were reprimanded for failing to ensure that SAFS complied with MAS’ AML/CFT requirements . SAFS experienced significant business growth but its AML/CFT controls did not keep pace with the growth and were inade… |        |
| Hybrid   | to abuse Singapore’s financial system for illicit purposes. KEY AREA OF FOCUS Money Laundering -Related Control Breaches 19MAS imposed a composition penalty of S$2.5m on SAFS . SAFS’ CEO, Mr Oliver Pascal Mivelaz and its COO, Mr Steve Knabl were reprimanded for failing to ensure that SAFS complied with MAS’ AML/CFT requirements . SAFS experienced significant business growth but its AML/CFT controls did not keep pace with the growth and were inade… |        |

### Q9: What are the three pillars of Singapore's AML framework mentioned in the report?

**Expected answer:** The strategy is underpinned by three pillars: Prevent, Detect, and Enforce. _(page_id:27)_

| Mode     | App answer                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Match? |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Keyword  | n of policy . 26LOOKING AHEAD Enforcing AML/CFT ControlsBuilding Enforcement Capabilities in the Digital Asset Ecosystem 27LOOKING AHEAD Building Enforcement Capabilities in the Digital Asset Ecosystem As the digital asset landscape continues to evolve, MAS has and will put in place regulations (including in the Payment Services Act and the Financial Services and Markets Act) to address key ML/TF risks, technology risks and risks to consumers . M… |        |
| Semantic | to abuse Singapore’s financial system for illicit purposes. KEY AREA OF FOCUS Money Laundering -Related Control Breaches 19MAS imposed a composition penalty of S$2.5m on SAFS . SAFS’ CEO, Mr Oliver Pascal Mivelaz and its COO, Mr Steve Knabl were reprimanded for failing to ensure that SAFS complied with MAS’ AML/CFT requirements . SAFS experienced significant business growth but its AML/CFT controls did not keep pace with the growth and were inade… |        |
| Hybrid   | to abuse Singapore’s financial system for illicit purposes. KEY AREA OF FOCUS Money Laundering -Related Control Breaches 19MAS imposed a composition penalty of S$2.5m on SAFS . SAFS’ CEO, Mr Oliver Pascal Mivelaz and its COO, Mr Steve Knabl were reprimanded for failing to ensure that SAFS complied with MAS’ AML/CFT requirements . SAFS experienced significant business growth but its AML/CFT controls did not keep pace with the growth and were inade… |        |

### Q10: What was the sentence given to former UOB representative Loh Sheng Yang for defrauding 17 victims?

**Expected answer:** He was sentenced to 68 months' imprisonment and issued a 14-year Prohibition Order. _(page_id:17)_

| Mode     | App answer                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Match? |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Keyword  | et participant who had offered higher prices or using those higher bid prices as the reference prices to sell to Fund B. 17MAS banned former personal banker, Mr Loh Sheng Yang (Mr Loh), from : ➢providing financial advisory services and performing regulated activity, and ➢from taking part in the management, acting as director or becoming a substantial shareholder of any financial advisory firm or capital markets services firm under the Financial A… |        |
| Semantic | et participant who had offered higher prices or using those higher bid prices as the reference prices to sell to Fund B. 17MAS banned former personal banker, Mr Loh Sheng Yang (Mr Loh), from : ➢providing financial advisory services and performing regulated activity, and ➢from taking part in the management, acting as director or becoming a substantial shareholder of any financial advisory firm or capital markets services firm under the Financial A… |        |
| Hybrid   | et participant who had offered higher prices or using those higher bid prices as the reference prices to sell to Fund B. 17MAS banned former personal banker, Mr Loh Sheng Yang (Mr Loh), from : ➢providing financial advisory services and performing regulated activity, and ➢from taking part in the management, acting as director or becoming a substantial shareholder of any financial advisory firm or capital markets services firm under the Financial A… |        |

### Q11: How many international regulators did MAS render assistance to under the IOSCO requests?

**Expected answer:** MAS rendered assistance in 92 IOSCO requests from 24 international regulators. _(page_id:25)_

| Mode     | App answer                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Match? |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Keyword  | TION MAS collaborates closely with international regulators and enforcement agencies to combat cross -border misconduct. 25 MAS rendered assistance in 92 IOSCO requests from 24 international regulators and sent 11 IOSCO requests to 8 international regulatorsINTERNATIONAL COOPERATION How is MAS involved? MAS is committed to rendering assistance, to the extent legally permissible, to our foreign counterparts under the IOSCO MMoU and EMMoU . MAS had… |        |
| Semantic | TION MAS collaborates closely with international regulators and enforcement agencies to combat cross -border misconduct. 25 MAS rendered assistance in 92 IOSCO requests from 24 international regulators and sent 11 IOSCO requests to 8 international regulatorsINTERNATIONAL COOPERATION How is MAS involved? MAS is committed to rendering assistance, to the extent legally permissible, to our foreign counterparts under the IOSCO MMoU and EMMoU . MAS had… |        |
| Hybrid   | TION MAS collaborates closely with international regulators and enforcement agencies to combat cross -border misconduct. 25 MAS rendered assistance in 92 IOSCO requests from 24 international regulators and sent 11 IOSCO requests to 8 international regulatorsINTERNATIONAL COOPERATION How is MAS involved? MAS is committed to rendering assistance, to the extent legally permissible, to our foreign counterparts under the IOSCO MMoU and EMMoU . MAS had… |        |

### Q12: What is the current status of the investigation into the $3 billion money laundering case?

**Expected answer:** MAS is in the process of reviewing AML/CFT breaches by financial institutions and their key staff, and will take fair and proportionate enforcement action. _(page_id:23)_

| Mode     | App answer                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Match? |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Keyword  | in obtaining information against the need to protect the integrity of investigations and any pending court proceedings. 23MAJOR ONGOING CASES Progress Update Eagle Hospitality Trust On 5 June 2020 , MAS and CAD launched a joint investigation into Eagle Hospitality Trust (EHT) for possible offences under the SFA. The investigation stemmed from a referral by Singapore Exchange Regulation (SGX RegCo ). This followed a review that was announced by MA… |        |
| Semantic | in obtaining information against the need to protect the integrity of investigations and any pending court proceedings. 23MAJOR ONGOING CASES Progress Update Eagle Hospitality Trust On 5 June 2020 , MAS and CAD launched a joint investigation into Eagle Hospitality Trust (EHT) for possible offences under the SFA. The investigation stemmed from a referral by Singapore Exchange Regulation (SGX RegCo ). This followed a review that was announced by MA… |        |
| Hybrid   | in obtaining information against the need to protect the integrity of investigations and any pending court proceedings. 23MAJOR ONGOING CASES Progress Update Eagle Hospitality Trust On 5 June 2020 , MAS and CAD launched a joint investigation into Eagle Hospitality Trust (EHT) for possible offences under the SFA. The investigation stemmed from a referral by Singapore Exchange Regulation (SGX RegCo ). This followed a review that was announced by MA… |        |

---

## Step 6: Edge Cases

| Test case             | Action                                           | Expected result                            |
| --------------------- | ------------------------------------------------ | ------------------------------------------ |
| Empty query in Search | Leave query blank and click Search               | No results or validation error             |
| Empty question in Ask | Leave question blank and click Ask               | No answer or validation error              |
| Irrelevant question   | Ask something unrelated to any uploaded document | Low-relevance answer or no match           |
| Adjust `top_k`        | Set top_k to 1, then to 10, compare results      | Fewer/more results returned                |
| Duplicate upload      | Upload the same file twice                       | Both should succeed with different doc_ids |
