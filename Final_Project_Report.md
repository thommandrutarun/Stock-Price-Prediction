# STOCK PRICE PREDICTION SYSTEM
## A PROJECT REPORT

Submitted in the partial fulfilment of the requirements
for the award of the degree of
**Master of Computer Applications**
In
**Department of Computer Science and Applications**

By
**[YOUR NAME]**
**[REGISTER NUMBER]**

Under the Supervision of
**[GUIDE NAME]**
Assistant Professor

---

## KONERU LAKSHMAIAH EDUCATION FOUNDATION
### DEPARTMENT OF COMPUTER SCIENCE AND APPLICATIONS

---

## DECLARATION
The Project Report entitled **“STOCK PRICE PREDICTION SYSTEM”** is a record of Bonafide work by **[YOUR NAME]**, submitted in partial fulfilment for the award of **Master of Computer Applications** in Computer Science and Applications at **[UNIVERSITY NAME]**. The results embodied in this report have not been copied from any other department/university/institute.

**Signature of the Student**  
**[YOUR NAME]**  
**([REGISTER NUMBER])**

---

## CERTIFICATE
This is to certify that the project report entitled **“STOCK PRICE PREDICTION SYSTEM”** submitted by **[YOUR NAME]** in partial fulfilment of the requirements for the award of **Master of Computer Applications** in Computer Science and Applications at **[UNIVERSITY NAME]**, is a record of Bonafide work carried out under our guidance and supervision.

**[GUIDE NAME]**  
(Supervisor)

**[HOD NAME]**  
(Head of the Department)

---

## ACKNOWLEDGEMENT
I am thankful to my guide, **[GUIDE NAME]**, Assistant Professor, Department of CSA, for his valuable guidance and encouragement. His helpful attitude and suggestions have contributed to the successful completion of this project report.

I would like to express my sincere gratitude to **[HOD NAME]**, Head of the Department of CSA, for his kind support and encouragement throughout the course of this study and the successful completion of the project report.

I also extend my heartfelt thanks to the Management and the Department of CSA for their constant support and encouragement, which played a vital role in the completion of this project report.

**[YOUR NAME]**

---

## TABLE OF CONTENT
1.  **ABSTRACT** ................................................ 1
2.  **CHAPTER 1: INTRODUCTION** ................................. 2
    *   1.1 Project Scope ....................................... 3
    *   1.2 Proposed System ..................................... 4
    *   1.3 Feasibility Study ................................... 5
    *   1.4 SRS ................................................. 6
    *   1.5 System Features ..................................... 7
    *   1.6 External Interface Requirements ..................... 8
3.  **CHAPTER 2: PROBLEM STATEMENT** ............................ 9
4.  **CHAPTER 3: REQUIREMENT ANALYSIS** ........................ 10
    *   3.1 Software and Hardware Requirements ................. 11
    *   3.2 Technical Feasibility .............................. 12
    *   3.3 Economic Feasibility ............................... 13
    *   3.4 Social Feasibility ................................. 14
5.  **CHAPTER 4: SOFTWARE DESIGN** ............................. 15
    *   4.1 Architecture ....................................... 16
    *   4.2 Use Case Diagram ................................... 17
    *   4.3 Class Diagram ...................................... 18
    *   4.4 Sequence Diagram ................................... 19
    *   4.5 Activity Diagram ................................... 20
    *   4.6 ER Diagram ......................................... 21
6.  **CHAPTER 5: IMPLEMENTATION** .............................. 22
7.  **CHAPTER 6: TESTING** ..................................... 35
8.  **CHAPTER 7: ALGORITHMS** .................................. 38
9.  **CHAPTER 8: CODE** ........................................ 40
10. **CHAPTER 9: TEST CASE** ................................... 52
11. **CHAPTER 10: INPUT AND OUTPUT SCREEN** .................... 53
12. **CHAPTER 11: CONCLUSION** ................................. 56
13. **CHAPTER 12: LITERATURE REVIEW** .......................... 57
14. **CHAPTER 13: REFERENCES** ................................. 60

---

## ABSTRACT
In this project, we describe the design and implementation of a **Stock Price Prediction System** based on Artificial Intelligence. The stock market is a highly volatile environment, and predicting future trends is essential for minimizing investor risk. The proposed system utilizes **Long Short-Term Memory (LSTM)** networks, a specialized form of Deep Learning, to analyze historical time-series data and provide accurate forecasts. This report details the technical architecture, implementation in Python, and the user interface built to democratize access to financial forecasting tools.

**KEYWORDS:** Stock Prediction, LSTM, Deep Learning, Python, Flask, Financial Analysis.

---

## CHAPTER 1: INTRODUCTION
A Stock Price Prediction System is a software application that employs historical data and analytical models to estimate future market trends. In the modern era of data-driven finance, these systems are used by both institutional and retail investors to make informed decisions. Artificial Intelligence, particularly **Recurrent Neural Networks (RNNs)**, has revolutionized this field by identifying complex patterns that traditional statistical models miss.

### 1.1 PROJECT SCOPE
#### 1.1.1 Existing System
Most existing systems rely on technical analysis indicators (RSI, Moving Averages) which are lagging in nature. Manual calculations in spreadsheets are prone to error and cannot process the vast amounts of historical data required for deep learning.
#### 1.1.2 Disadvantages of Existing System
*   Lack of predictive power for non-linear trends.
*   High latency in manual data updates.
*   Fragmented tools for analysis and portfolio tracking.

### 1.2 PROPOSED SYSTEM
The proposed system is an integrated web platform that combines real-time data fetching with an AI-driven prediction engine. It utilizes **LSTM (Long Short-Term Memory)** networks to provide 5-day future forecasts. The system features a modern, responsive dashboard with interactive charts, a virtual trading simulator, and an admin audit trail.

### 1.3 FEASIBILITY STUDY
#### 1.3.1 Technical Feasibility
The project uses the Python ecosystem (TensorFlow, Flask) and MySQL. These technologies are stable, well-supported, and capable of handling local or cloud deployment.
#### 1.3.2 Economic Feasibility
By using open-source libraries, development costs are kept to a minimum. 
#### 1.3.3 Operational Feasibility
The system is designed for ease of use, ensuring that users with basic financial knowledge can interpret forecasts and manage their portfolios effectively.

### 1.4 SOFTWARE REQUIREMENT SPECIFICATION (SRS)
The system must provide secure user authentication via JWT, fetch real-time data from financial APIs with minimal latency, provide visualization within 2 seconds, and ensure data integrity within the transaction engine.

### 1.5 SYSTEM FEATURES
*   **User Management**: Registration and secure login.
*   **Prediction Engine**: AI-powered 5-day forecasts.
*   **Virtual Trading**: Interface for "buying" and "selling" stocks.
*   **Portfolio Tracking**: Real-time P/L calculation.

---

## CHAPTER 2: PROBLEM STATEMENT
The primary challenge in stock market participation is volatility. Investors often lack the quantitative tools to assess future risks. There is a critical need for a centralized, AI-powered system that can analyze deep temporal dependencies in market data and provide reliable, visualized forecasts to assist in strategic planning and risk management.

---

## CHAPTER 3: REQUIREMENT ANALYSIS
### 3.1 SOFTWARE AND HARDWARE REQUIREMENTS
*   **Operating System**: Windows 10/11
*   **RAM**: 8 GB (16 GB Recommended for model training)
*   **Processor**: Intel Core i5 or higher
*   **Software**: Python 3.8+, VS Code, MySQL 8.0

### 3.2 TECHNICAL FEASIBILITY
The technical requirements of the system are modest. The leverage of high-performance libraries like NumPy and TensorFlow ensures that even complex matrix operations are handled efficiently on standard hardware.

---

## CHAPTER 4: SOFTWARE DESIGN
### 4.1 Architecture
Architecture diagrams provide clarity in software design, aiding in decision making and serving as the primary documentation for the system's structure. This project follows a **Three-Tier Architecture** (Presentation, Logic, Data).

### 4.2 USE CASE DIAGRAM
A use case diagram is a visual representation of the interactions between actors (users/admins) and the system. It illustrates the various workflows available for achieving specific goals.

```mermaid
graph LR
    User((User))
    Admin((Admin))
    
    User --> Login[Login]
    User --> Predict[Get AI Prediction]
    User --> Trade[Virtual Trading]
    
    Admin --> Logs[View Audit Logs]
    Admin --> Manage[Manage User Roles]
```

### 4.3 CLASS DIAGRAM
The class diagram describes the static structure of the system by showing its classes, attributes, operations, and the relationships among objects.

```mermaid
classDiagram
    class User {
        +int id
        +string email
        +register()
    }
    class StockModel {
        +fetch()
        +predict()
    }
    class Portfolio {
        +buy()
        +sell()
    }
    User "1" -- "1" Portfolio
    Portfolio "*" -- "1" StockModel
```

### 4.4 ER DIAGRAM
An ER model is a blueprint of the database. It identifies the entities and the relationships between them to ensure logical data consistency.

```mermaid
erDiagram
    USERS ||--o{ TRANSACTIONS : record
    USERS ||--o{ PORTFOLIO : hold
    USERS {
        id int
        email string
        balance decimal
    }
```
---

## CHAPTER 5: IMPLEMENTATION
Design and Implementation of a Stock Price Prediction System Based on Artificial Intelligence.

### 5.1 INSTALLING PYTHON
1.  **Download**: Visit the official website [python.org/downloads](https://www.python.org/downloads/) and select the latest stable version (3.10+).
2.  **Setup**: Run the executable, ensure the "Add Python to PATH" checkbox is ticked, and select "Install Now".
3.  **Verification**: Open the command prompt and type `python --version` to confirm successful installation.

### 5.2 INSTALLING VISUAL STUDIO CODE & PACKAGES
1.  **IDE**: Download and install VS Code for a robust coding environment.
2.  **Packages**: Open the terminal as administrator and run the following commands:
    *   `pip install numpy pandas matplotlib scikit-learn tensorflow-cpu flask flask-cors flask-jwt-extended yfinance`
    *   Example: `pip install numpy` for high-performance numerical computing.

### 5.3 INTRODUCTION TO PYTHON
Python is a high-level, interpreted, interactive, and object-oriented scripting language. It is designed to be highly readable, using English keywords where other languages use punctuation.

#### 5.3.1 Python Concepts
Python is an open-source, general-purpose language that supports multiple programming paradigms, including Procedural, Functional, and Object-Oriented Programming (OOP).
*   **Interpreted**: Python is processed at runtime by the interpreter; no compilation is needed before execution.
*   **Beginner's Language**: Its simple structure and clear syntax make it an ideal starting point for developers.

#### 5.3.2 Variables & Data Types
Variables are reserved memory locations to store values. Python is dynamically typed, meaning you do not need to explicitly declare the type of data a variable holds.
*   **Numbers**: Integers and Decimals.
*   **Strings**: Contiguous sets of characters.
*   **Lists**: Versatile compound data types, similar to arrays.
*   **Dictionaries**: Hash table-based key-pair mappings.

#### 5.3.3 Object-Oriented Programming (OOP)
OOP is a paradigm that uses "objects" to encapsulate data and behaviors.
*   **Classes**: Templates for creating objects.
*   **Inheritance**: Allows a class to derive attributes from another class, facilitating code reuse and modification without changing the original component.
*   **Operator Overloading**: Objects can respond to built-in Python actions like addition (+) or indexing ([]).

#### 5.3.4 Exceptions
Exceptions are events that occur during execution that disrupt the normal flow of instructions. Python's `try-except` blocks allow for graceful error handling, ensuring that a single fault doesn't crash the entire application.

### 5.4 PYTHON WEB FRAMEWORKS
A web framework is a code library that simplifies the development of reliable and scalable web applications.
*   **Flask**: A micro-framework used in this project. It is lightweight, flexible, and allows for rapid development of RESTful APIs.
*   **Django**: A "batteries-included" framework suited for large-scale enterprise applications.

### 5.5 WORKING OF PROJECT MODULES
1.  **Authentication Module**: Utilizes JWT (JSON Web Tokens) to secure API endpoints. Every request to the prediction or trading engine must include a valid token.
2.  **Stock Analysis Module**: Leverages the `yfinance` library to fetch historical price data. It handles multi-interval data (1m, 1d) and applies technical normalization.
3.  **Prediction Module**: Implements the **LSTM** model. It loads pre-trained weights or trains on-the-fly to provide predictive directional trends.
4.  **Virtual Trade Engine**: Simulates a brokerage environment. It updates the user's MySQL wallet balance and records transactions in the ledger table.

---

## CHAPTER 6: TESTING
### 6.1 TESTING INTRODUCTION
Testing is the process of evaluating a system to verify that it satisfies specified requirements and identifies defects.

### 6.2 TESTING OBJECTIVES
1.  Ensure auth logic prevents unauthorized access to user portfolios.
2.  Validate the prediction engine's directional output against held-out data.
3.  Confirm that virtual transactions (Buy/Sell) correctly update the database schema.

### 6.3 LEVELS OF TESTING
*   **Unit Testing**: Testing individual functions like `fetch_data()` or `calculate_loss()`.
*   **Integration Testing**: Testing the interaction between the Flask API and the MySQL database.
*   **System Testing**: Validating the end-to-end user journey from registration to 5-day forecast display.

---

## CHAPTER 7: ALGORITHMS
### 7.1 DEEP LEARNING & RNNs
Deep Learning is a subset of Machine Learning inspired by the structure of the human brain. Recurrent Neural Networks (RNNs) are specialized for sequential data, making them ideal for time-series forecasting.

### 7.2 LONG SHORT-TERM MEMORY (LSTM)
LSTM is an advanced RNN architecture designed to solve the "vanishing gradient" problem. It uses a series of "gates" to manage the flow of information:
1.  **Forget Gate**: Decides what information is irrelevant from previous states.
2.  **Input Gate**: Learns which new information is important to store.
3.  **Output Gate**: Determines what the next hidden state should be.

This "memory" allows the model to capture trends from 60 days ago when predicting tomorrow's price, a feature traditional models lack.

---

## CHAPTER 8: CODE
*(Technical snippets providing core logic)*

### 8.1 BACKEND (MODEL LOADING)
```python
def load_and_predict(symbol, days=60):
    data = download_stock_data(symbol)
    scaled_data = scaler.fit_transform(data)
    model = load_model('lstm_weights.h5')
    predictions = model.predict(scaled_data[-days:])
    return inverse_transform(predictions)
```

### 8.2 FRONTEND (TOKEN STORAGE)
```javascript
const login = async (email, password) => {
    const res = await fetch('/api/auth/login', { method: 'POST', body: JSON.stringify({email, password}) });
    const data = await res.json();
    if(data.token) localStorage.setItem('jwt', data.token);
};
```

---

## CHAPTER 9: TEST CASE
|  ID  |    Description     |      Input                  |  Expected Output        | Status |
|------|--------------------|-----------------------------|-------------------------|--------|
| TC01 | Token Verification | GET /api/predict (No Token) | Unauthorised (401)      | PASS   |
| TC02 | Data Extraction    | Symbol: "MSFT"              | JSON Pricing List       | PASS   |
| TC03 | Wallet Calculation | Balance: 100, Cost: 110     | Insufficient Balance!   | PASS   |

---
