from flask import Flask, request, jsonify
from flask_cors import CORS
from flask_bcrypt import Bcrypt
from flask_jwt_extended import (
    JWTManager,
    create_access_token,
    jwt_required,
    get_jwt_identity,
)
import datetime as dt
import yfinance as yf
import mysql.connector
import pandas as pd
from functools import wraps

try:
    from lstm_model import predict_lstm
    HAS_LSTM = True
except ImportError:
    print("Warning: LSTM model dependencies not found. AI prediction will be disabled.")
    HAS_LSTM = False
    def predict_lstm(*args, **kwargs):
        # Return an empty list or special value that app.py can identify
        return None


import os
from dotenv import load_dotenv

load_dotenv()  # Load .env file

# -------- CONFIG --------

app = Flask(__name__)

# Configure CORS - explicitly allow null origin for file:// protocol support
CORS(
    app,
    resources={
        r"/api/*": {
            "origins": ["*", "null"],
            "supports_credentials": True,
        }
    },
)

bcrypt = Bcrypt(app)
jwt = JWTManager(app)

app.config["JWT_SECRET_KEY"] = os.getenv("JWT_SECRET_KEY")
if not app.config["JWT_SECRET_KEY"]:
    # For local dev fallback, but ideally from .env
    app.config["JWT_SECRET_KEY"] = "dev-secret-key-123"

app.config["SECRET_KEY"] = os.getenv("SECRET_KEY", os.urandom(24).hex())
app.config["SESSION_COOKIE_HTTPONLY"] = True
app.config["SESSION_COOKIE_SAMESITE"] = 'Lax'
# app.config["SESSION_COOKIE_SECURE"] = True # Enable if deploying with HTTPS

app.config["DB_HOST"] = os.getenv("DB_HOST", "localhost")
app.config["DB_USER"] = os.getenv("DB_USER", "root")
app.config["DB_PASSWORD"] = os.getenv("DB_PASSWORD", "")
app.config["DB_NAME"] = os.getenv("DB_NAME", "stock_prediction")
app.config["SUPER_ADMIN_EMAIL"] = os.getenv("SUPER_ADMIN_EMAIL")


def get_db():
    return mysql.connector.connect(
        host=app.config["DB_HOST"],
        user=app.config["DB_USER"],
        password=app.config["DB_PASSWORD"],
        database=app.config["DB_NAME"],
    )


# -------- ADMIN HELPER --------

def admin_required(fn):
    @wraps(fn)
    @jwt_required()
    def wrapper(*args, **kwargs):
        user_id = int(get_jwt_identity())
        conn = get_db()
        cur = conn.cursor(dictionary=True)
        cur.execute("SELECT role FROM users WHERE id = %s", (user_id,))
        row = cur.fetchone()
        cur.close()
        conn.close()
        if not row or row["role"] != "admin":
            return jsonify({"message": "Admin access required"}), 403
        return fn(*args, **kwargs)

    return wrapper


def log_admin_action(admin_email, action, target):
    try:
        conn = get_db()
        cur = conn.cursor()
        cur.execute(
            "INSERT INTO admin_logs (admin_email, action, target) VALUES (%s, %s, %s)",
            (admin_email, action, target)
        )
        conn.commit()
        cur.close()
        conn.close()
    except Exception as e:
        print(f"Failed to log admin action: {e}")


# -------- AUTH ROUTES --------

@app.route("/api/auth/register", methods=["POST"])
def register():
    data = request.get_json() or {}
    name = data.get("name")
    email = data.get("email")
    password = data.get("password")
    phone = data.get("phone")
    dob = data.get("dob")   # "YYYY-MM-DD"
    profession = data.get("profession")

    if not name or not email or not password:
        return jsonify({"message": "All fields are required"}), 400

    conn = get_db()
    cur = conn.cursor(dictionary=True)

    # Check if user already exists
    # Check if user already exists (email or phone)
    cur.execute("SELECT email, phone FROM users WHERE email = %s OR phone = %s", (email, phone))
    existing_user = cur.fetchone()

    if existing_user:
        cur.close()
        conn.close()
        
        # Determine which field matched
        if existing_user["email"] == email and existing_user["phone"] == phone:
             return jsonify({"message": f"User already exists with email {email} and phone {phone}"}), 400
        elif existing_user["email"] == email:
             return jsonify({"message": f"User already exists with email {email}"}), 400
        elif existing_user["phone"] == phone:
             return jsonify({"message": f"User already exists with phone {phone}"}), 400
        else:
             return jsonify({"message": "User already exists"}), 400

    pw_hash = bcrypt.generate_password_hash(password).decode("utf-8")

    try:
        # Avoid empty string for date
        sql_dob = dob if dob and dob.strip() else None

        cur.execute(
            """
            INSERT INTO users (name, email, password, phone, dob, profession, role, wallet_balance)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (name, email, pw_hash, phone, sql_dob, profession, "user", 100000.0),
        )
        conn.commit()
    except Exception as e:
        conn.rollback()
        cur.close()
        conn.close()
        print(f"DEBUG: Registration Error: {e}")
        return jsonify({"message": f"Database error: {str(e)}"}), 500

    cur.close()
    conn.close()

    return jsonify({"message": "Registered successfully"}), 201


@app.route("/api/auth/login", methods=["POST"])
def login():
    data = request.get_json() or {}
    email = data.get("email")
    password = data.get("password")

    if not email or not password:
        return jsonify({"message": "Email and password are required"}), 400

    conn = get_db()
    cur = conn.cursor(dictionary=True)
    cur.execute(
        "SELECT id, name, email, password, role, wallet_balance FROM users WHERE email = %s",
        (email,),
    )

    user = cur.fetchone()
    cur.close()
    conn.close()

    if not user or not bcrypt.check_password_hash(user["password"], password):
        return jsonify({"message": "Invalid credentials"}), 401

    user_id = user["id"]
    token = create_access_token(identity=str(user_id))

    return (
        jsonify(
            {
                "access_token": token,
                "user": {
                    "email": user["email"],
                    "name": user["name"],
                    "role": user["role"],
                    "wallet_balance": float(user.get("wallet_balance") or 0)
                },
            }
        ),
        200,
    )

# -------- PASSWORD RECOVERY --------
import secrets

def send_reset_email(to_email, token, reset_url=None):
    import smtplib
    from email.mime.text import MIMEText
    
    mail_server = os.getenv("MAIL_SERVER", "smtp.gmail.com")
    mail_port = int(os.getenv("MAIL_PORT", "587"))
    mail_user = os.getenv("MAIL_USERNAME")
    mail_pass = os.getenv("MAIL_PASSWORD")

    if not mail_user or not mail_pass:
        print("SMTP credentials missing in .env. Email cannot be sent.")
        return False

    if not reset_url:
        reset_url = f"http://127.0.0.1:5500/reset_password.html?token={token}"
        
    msg_body = f"Hello,\n\nYou requested to reset your password. Use the link below to set a new one:\n\n{reset_url}\n\nThis link is valid for 1 hour."
    
    msg = MIMEText(msg_body)
    msg['Subject'] = 'Stock Price Prediction System - Password Reset'
    msg['From'] = mail_user
    msg['To'] = to_email

    try:
        with smtplib.SMTP(mail_server, mail_port) as server:
            server.starttls()
            server.login(mail_user, mail_pass)
            server.sendmail(mail_user, [to_email], msg.as_string())
        return True, "Sent"
    except Exception as e:
        print(f"SMTP Error sending mail to {to_email}: {e}")
        return False, str(e)


@app.route("/api/auth/forgot-password", methods=["POST"])
def forgot_password():
    data = request.get_json() or {}
    email = data.get("email")

    if not email:
        return jsonify({"message": "Email is required"}), 400

    conn = get_db()
    cur = conn.cursor(dictionary=True)
    cur.execute("SELECT id FROM users WHERE email = %s", (email,))
    user = cur.fetchone()

    if not user:
        # Avoid user enum: return success even if email not found for safety
        cur.close()
        conn.close()
        return jsonify({"message": "If that email is registered, a reset link has been sent."}), 200

    # Generate Token
    token = secrets.token_hex(20)
    # Expire in 1 hour
    expiry = dt.datetime.now() + dt.timedelta(hours=1)

    cur.execute(
        "UPDATE users SET reset_token = %s, reset_token_expiry = %s WHERE id = %s",
        (token, expiry, user["id"])
    )
    conn.commit()
    cur.close()
    conn.close()

    # Dynamically build the reset link based on where the request came from
    referer = request.headers.get("Referer", "")
    if referer and "forgot_password.html" in referer:
        # If referer is http://127.0.0.1:5500/frontend/forgot_password.html
        # or http://127.0.0.1:5500/forgot_password.html
        base_url = referer.split("?")[0].replace("forgot_password.html", "reset_password.html")
        reset_url = f"{base_url}?token={token}"
    else:
        # Fallback to the default URL mapping from the previous static logic
        # Just in case referer is blocked
        origin = request.headers.get("Origin", "http://127.0.0.1:5500")
        reset_url = f"{origin}/frontend/reset_password.html?token={token}"

    sent, error_msg = send_reset_email(email, token, reset_url)
    if sent:
         return jsonify({"message": "Reset link sent to your email."}), 200
    else:
         return jsonify({"message": f"Email sending failed: {error_msg}"}), 500


@app.route("/api/auth/reset-password", methods=["POST"])
def reset_password():
    data = request.get_json() or {}
    token = data.get("token")
    new_password = data.get("password")

    if not token or not new_password:
         return jsonify({"message": "Token and password are required"}), 400

    conn = get_db()
    cur = conn.cursor(dictionary=True)
    cur.execute(
        "SELECT id, reset_token_expiry FROM users WHERE reset_token = %s",
        (token,)
    )
    user = cur.fetchone()

    if not user:
        cur.close()
        conn.close()
        return jsonify({"message": "Invalid or expired reset token"}), 400

    expiry = user["reset_token_expiry"]
    if isinstance(expiry, str):
         expiry = dt.datetime.strptime(expiry, "%Y-%m-%d %H:%M:%S")

    if expiry < dt.datetime.now():
        cur.close()
        conn.close()
        return jsonify({"message": "Reset token has expired"}), 400

    # Hash and Update
    pw_hash = bcrypt.generate_password_hash(new_password).decode("utf-8")
    cur.execute(
        "UPDATE users SET password = %s, reset_token = NULL, reset_token_expiry = NULL WHERE id = %s",
        (pw_hash, user["id"])
    )
    conn.commit()
    cur.close()
    conn.close()

    return jsonify({"message": "Password updated successfully."}), 200


# -------- ADMIN ENDPOINTS --------

@app.route("/api/admin/users")
@admin_required
def list_users():
    conn = get_db()
    cur = conn.cursor(dictionary=True)
    cur.execute(
        "SELECT id, name, email, phone, dob, profession, role "
        "FROM users ORDER BY id"
    )
    users = cur.fetchall()
    cur.close()
    conn.close()
    
    # helper for json serialization
    safe_users = []
    for u in users:
        # Convert date to string
        if isinstance(u.get("dob"), (dt.date, dt.datetime)):
             u["dob"] = str(u["dob"])
        safe_users.append(u)

    return jsonify({"users": safe_users})


@app.route("/api/admin/users/<int:user_id>", methods=["DELETE"])
@admin_required
def delete_user(user_id):
    current_admin_id = int(get_jwt_identity())
    
    conn = get_db()
    cur = conn.cursor(dictionary=True)
    
    # Get Admin Email for logging
    cur.execute("SELECT email FROM users WHERE id = %s", (current_admin_id,))
    admin = cur.fetchone()
    admin_email = admin["email"] if admin else "unknown"

    # Check if user exists
    cur.execute("SELECT email, role FROM users WHERE id = %s", (user_id,))
    user = cur.fetchone()
    
    if not user:
        cur.close()
        conn.close()
        return jsonify({"message": "User not found"}), 404
        
    if user['email'] == app.config["SUPER_ADMIN_EMAIL"]:
        cur.close()
        conn.close()
        return jsonify({"message": "Action not allowed on Super Admin account"}), 403

    try:
        cur.execute("DELETE FROM users WHERE id = %s", (user_id,))
        conn.commit()
        
        # LOG ACTION
        cur.close()  # close dict cursor to use helper if needed, or just insert here. 
        # Actually helper manages connection, so close first.
        conn.close()
        
        log_admin_action(admin_email, "DELETE_USER", f"ID: {user_id}, Email: {user['email']}")
        
        return jsonify({"message": "User deleted successfully"}), 200
    except Exception as e:
        if conn.is_connected():
            conn.rollback()
            conn.close()
        print(f"Error in delete_user: {e}")
        return jsonify({"message": "Failed to delete user"}), 500


@app.route("/api/admin/promote", methods=["POST"])
@admin_required
def promote_admin():
    data = request.get_json() or {}
    target_id = data.get("user_id")
    
    current_admin_id = int(get_jwt_identity())
    
    conn = get_db()
    cur = conn.cursor(dictionary=True)
    
    # Get current admin info
    cur.execute("SELECT email FROM users WHERE id = %s", (current_admin_id,))
    admin = cur.fetchone()
    admin_email = admin["email"]
    
    # Get target user
    cur.execute("SELECT email, role FROM users WHERE id = %s", (target_id,))
    target = cur.fetchone()
    
    if not target:
        cur.close()
        conn.close()
        return jsonify({"message": "User not found"}), 404
        
    if target["role"] == "admin":
        cur.close()
        conn.close()
        return jsonify({"message": "User is already admin"}), 400

    try:
        cur.execute("UPDATE users SET role = 'admin' WHERE id = %s", (target_id,))
        conn.commit()
        cur.close()
        conn.close()
        
        log_admin_action(admin_email, "PROMOTE_ADMIN", f"ID: {target_id}, Email: {target['email']}")
        return jsonify({"message": "User promoted to Admin"}), 200
    except Exception as e:
        print(f"Error in promote_admin: {e}")
        return jsonify({"message": "Failed to promote user"}), 500


@app.route("/api/admin/revoke", methods=["POST"])
@admin_required
def revoke_admin():
    data = request.get_json() or {}
    target_id = data.get("user_id")
    
    current_admin_id = int(get_jwt_identity())
    
    conn = get_db()
    cur = conn.cursor(dictionary=True)
    
    # Get current admin info
    cur.execute("SELECT email FROM users WHERE id = %s", (current_admin_id,))
    admin = cur.fetchone()
    admin_email = admin["email"]
    
    # Get target user
    cur.execute("SELECT email, role FROM users WHERE id = %s", (target_id,))
    target = cur.fetchone()
    
    if not target:
        cur.close()
        conn.close()
        return jsonify({"message": "User not found"}), 404
    
    # PROTECT SUPER ADMIN
    if target["email"] == app.config["SUPER_ADMIN_EMAIL"]:
        cur.close()
        conn.close()
        return jsonify({"message": "Action not allowed on Super Admin account"}), 403

    try:
        cur.execute("UPDATE users SET role = 'user' WHERE id = %s", (target_id,))
        conn.commit()
        cur.close()
        conn.close()
        
        log_admin_action(admin_email, "REVOKE_ADMIN", f"ID: {target_id}, Email: {target['email']}")
        return jsonify({"message": "Admin privileges revoked"}), 200
    except Exception as e:
        print(f"Error in revoke_admin: {e}")
        return jsonify({"message": "Failed to revoke admin"}), 500


@app.route("/api/admin/logs")
@admin_required
def get_admin_logs():
    current_admin_id = int(get_jwt_identity())
    
    conn = get_db()
    cur = conn.cursor(dictionary=True)
    
    # Verify Super Admin
    cur.execute("SELECT email FROM users WHERE id = %s", (current_admin_id,))
    admin = cur.fetchone()
    
    if not admin or admin["email"] != app.config["SUPER_ADMIN_EMAIL"]:
        cur.close()
        conn.close()
        return jsonify({"message": "Access Denied"}), 403

    cur.execute("SELECT * FROM admin_logs ORDER BY timestamp DESC LIMIT 100")
    logs = cur.fetchall()
    
    cur.close()
    conn.close()
    
    # Format timestamps
    safe_logs = []
    for l in logs:
        if isinstance(l.get("timestamp"), (dt.date, dt.datetime)):
            l["timestamp"] = l["timestamp"].strftime("%Y-%m-%d %H:%M:%S")
        safe_logs.append(l)

    return jsonify({"logs": safe_logs})


# -------- CONTACT & MESSAGES --------

@app.route("/api/contact", methods=["POST"])
def contact_us():
    data = request.get_json() or {}
    name = data.get("name")
    email = data.get("email")
    subject = data.get("subject")
    message = data.get("message")

    if not name or not email or not message:
        return jsonify({"message": "Name, email, and message are required"}), 400

    conn = get_db()
    cur = conn.cursor()
    try:
        cur.execute(
            """
            INSERT INTO messages (name, email, subject, message)
            VALUES (%s, %s, %s, %s)
            """,
            (name, email, subject, message)
        )
        conn.commit()
        return jsonify({"message": "Message sent successfully"}), 201
    except Exception as e:
        print(f"Error saving message: {e}")
        return jsonify({"message": "Failed to send message"}), 500
    finally:
        cur.close()
        conn.close()


@app.route("/api/admin/messages")
@admin_required
def list_messages():
    conn = get_db()
    cur = conn.cursor(dictionary=True)
    cur.execute("SELECT * FROM messages ORDER BY timestamp DESC")
    messages = cur.fetchall()
    cur.close()
    conn.close()
    
    # Format timestamps
    safe_msgs = []
    for m in messages:
        if isinstance(m.get("timestamp"), (dt.date, dt.datetime)):
            m["timestamp"] = m["timestamp"].strftime("%Y-%m-%d %H:%M:%S")
        safe_msgs.append(m)
        
    return jsonify({"messages": safe_msgs})



# -------- yfinance HELPER --------

def get_history(symbol: str, period: str):
    symbol = symbol.upper().strip()
    
    # Map frontend period to yfinance period + interval
    # 1d -> 1d period, 5m interval
    # 1w -> 5d period, 15m interval? Or 1mo period? 
    # yfinance '1w' period doesn't exist? It does. '5d', '1mo', etc.
    # valid periods: 1d,5d,1mo,3mo,6mo,1y,2y,5y,10y,ytd,max
    
    # We map user "1W" -> "5d" (trading week) or "1mo"? "5d" is usually standard for 1 week view.
    # User "3Y" -> "5y"? yfinance doesn't have 3y. We can use "5y" and slice? Or "5y" is fine.
    
    period_config = {
        "1m":  {"p": "5d",  "i": "1m"},
        "5m":  {"p": "1mo", "i": "5m"},
        "15m": {"p": "1mo", "i": "15m"},
        "1d":  {"p": "1d",  "i": "5m"},
        "1w":  {"p": "5d",  "i": "15m"},
        "1mo": {"p": "1mo", "i": "1h"},  # 1h for 1mo is good detail
        "3mo": {"p": "3mo", "i": "1d"},
        "6mo": {"p": "6mo", "i": "1d"},
        "1y":  {"p": "1y",  "i": "1d"},
        "2y":  {"p": "2y",  "i": "1d"},
        "3y":  {"p": "3y",  "i": "1wk"}, # 3y not supported natively, fetch 5y
        "5y":  {"p": "5y",  "i": "1wk"},
        "max": {"p": "max", "i": "1wk"}, # or 1mo
    }
    
    config = period_config.get(period, {"p": "1mo", "i": "1d"})
    
    # For 'all' we map to 'max'
    if period == "all":
        config = period_config["max"]
        
    data = yf.download(
        symbol, 
        period=config["p"], 
        interval=config["i"], 
        progress=False
    )
    
    # Flatten MultiIndex if present
    # yfinance < 0.2 returns (Open, High, ..)
    # yfinance >= 0.2 returns (Price, Ticker) -> we want Price level
    if isinstance(data.columns, pd.MultiIndex):
        # We assume level 0 is the price type (Open, Close, etc) and level 1 is Ticker
        # Check if 'Close' is in level 0
        if "Close" in data.columns.get_level_values(0):
             data.columns = data.columns.get_level_values(0)
        else:
             # Maybe swapped?
             data.columns = data.columns.droplevel(1)

    if data.empty:
        raise ValueError(f"No price data found for {symbol}. Market might be closed or symbol invalid.")

    # Standardize columns
    df = data.reset_index()
    
    # 3y filter logic
    if period == "3y":
        cutoff = dt.datetime.now() - dt.timedelta(days=3*365)
        date_col = "Date" if "Date" in df.columns else "Datetime"
        if date_col in df.columns:
            df[date_col] = pd.to_datetime(df[date_col]).dt.tz_localize(None)
            df = df[df[date_col] >= cutoff]

    print(f"DEBUG: get_history({symbol}, {period}) -> shape {df.shape}")

    # Normalize column names to Title Case for checking
    # Some versions return 'open', some 'Open'
    # we want to ensure we have 'Date'/'Datetime' and 'Open','High','Low','Close'
    
    # Create map of lower->actual
    col_map = {c.lower(): c for c in df.columns}
    
    # Find Date column
    date_col = col_map.get("date") or col_map.get("datetime")
    
    if not date_col:
        # Fallback, use index if it is a DatetimeIndex and wasn't reset properly?
        # But we did reset_index().
        pass

    final_cols = {}
    if date_col:
        final_cols["date"] = date_col
    
    for needed in ["open", "high", "low", "close"]:
        if needed in col_map:
            final_cols[needed] = col_map[needed]
        elif "close" in col_map:
             # Fallback: if 'open' missing (unlikely for daily, but maybe), use close
             final_cols[needed] = col_map["close"]

    # Construct new DF
    new_df = pd.DataFrame()
    for new_name, old_name in final_cols.items():
        new_df[new_name] = df[old_name]

    return new_df




# -------- STOCK HISTORY --------

@app.route("/api/stocks/<symbol>/history")
@jwt_required()
def stock_history(symbol):
    period = request.args.get("period", "1mo").lower()
    try:
        hist = get_history(symbol, period)
    except ValueError as e:
        # Instead of 404 w/ error, return 200 with empty list to avoid console errors
        return jsonify({"prices": [], "message": str(e)}), 200
    except Exception as e:
        import traceback
        traceback.print_exc()
        print(f"Error fetching history for {symbol}: {e}")
        return (
            jsonify(
                {
                    "prices": [],
                    "message": f"Stock data provider error: {str(e)}",
                }
            ),
            502,
        )

    # Convert to struct
    # hist has lower case columns: date, open, high, low, close
    # Intraday dates might include time
    
    # Helper to format date
    def fmt_date(d):
        if isinstance(d, pd.Timestamp):
            # If intraday (has non-zero time), keep time
            if d.time() != dt.time(0, 0):
                return d.strftime("%Y-%m-%d %H:%M")
            return d.strftime("%Y-%m-%d")
        return str(d)

    data = []
    for _, row in hist.iterrows():
        entry = {
            "date": fmt_date(row["date"]),
            "open": float(row["open"]),
            "high": float(row["high"]),
            "low": float(row["low"]),
            "close": float(row["close"]),
        }
        data.append(entry)

    return jsonify({"prices": data}), 200


@app.route("/api/stocks/<symbol>/quote")
@jwt_required()
def stock_quote(symbol):
    try:
        # Fetch just the latest price or a small history
        # period='1d', interval='1m' is usually good for "current" price
        ticker = yf.Ticker(symbol)
        
        # FastTrack: use fast_info if available (newer yfinance)
        # However, fast_info sometimes fails on NS stocks. 
        # Safer to use history(period="1d") and take last close.
        
        hist = ticker.history(period="1d")
        if hist.empty:
            # Try 5d if 1d is empty (weekend/holiday)
            hist = ticker.history(period="5d")
        
        if hist.empty:
            return jsonify({"price": 0.0, "change": 0.0, "symbol": symbol}), 200

        current_price = hist["Close"].iloc[-1]
        
        # Calculate change if possible
        prev_close = hist["Open"].iloc[0] # or Close of prev day if we had it
        if len(hist) > 1:
            prev_close = hist["Close"].iloc[-2]
             
        change = current_price - prev_close
        percent = (change / prev_close) * 100 if prev_close != 0 else 0

        return jsonify({
            "symbol": symbol,
            "price": float(current_price),
            "change": float(change),
            "percent": float(percent)
        }), 200

    except Exception as e:
        print(f"Error fetching quote for {symbol}: {e}")
        return jsonify({"message": "Error fetching quote", "error": str(e)}), 500


# -------- NEWS & SENTIMENT --------

@app.route("/api/stocks/<symbol>/news")
@jwt_required()
def stock_news(symbol):
    try:
        ticker = yf.Ticker(symbol)
        news = ticker.news
        print(f"--- DEBUG NEWS FETCH for {symbol} ---")
        print(f"Type of news: {type(news)}")
        if news is None:
            print("News is None!")
            news = []
        safe_news = []
        for n in news:
            try:
                if not n: continue
                # Handle newer nested yfinance format
                content = n.get("content", {}) if isinstance(n, dict) else {}
                title = n.get("title") or content.get("title")
                publisher = n.get("publisher") or content.get("provider", {}).get("displayName")
                
                # Link parsing can be tricky
                link = "#"
                ct_url = content.get("clickThroughUrl")
                if isinstance(ct_url, dict):
                    link = ct_url.get("url") or "#"
                elif n.get("link"):
                    link = n.get("link")
                elif n.get("url"):
                    link = n.get("url")
                
                if title: # Only add if we have at least a title
                    safe_news.append({
                        "uuid": n.get("uuid") if isinstance(n, dict) else None,
                        "title": title,
                        "publisher": publisher or "Unknown",
                        "link": link,
                        "providerPublishTime": (n.get("providerPublishTime") if isinstance(n, dict) else None) or content.get("pubDate")
                    })
            except Exception as e:
                print(f"Skipping a news item due to error: {e}")
                continue
        return jsonify({"news": safe_news}), 200
    except Exception as e:
        print(f"Error fetching news for {symbol}: {e}")
        return jsonify({"message": "Error fetching news", "error": str(e)}), 500


@app.route("/api/stocks/<symbol>/sentiment")
@jwt_required()
def stock_sentiment(symbol):
    try:
        ticker = yf.Ticker(symbol)
        news = ticker.news if ticker.news else []
        
        bullish_words = ['up', 'rise', 'gain', 'growth', 'positive', 'buy', 'bull', 'surge', 'high', 'profit', 'beat']
        bearish_words = ['down', 'fall', 'loss', 'decline', 'negative', 'sell', 'bear', 'drop', 'low', 'miss', 'debt']
        
        score = 0
        count = 0
        for item in news:
            content = item.get("content", {})
            title = (item.get('title') or content.get('title') or "").lower()
            count += 1
            for word in bullish_words:
                if word in title: score += 1
            for word in bearish_words:
                if word in title: score -= 1
        
        sentiment = "Neutral"
        if score > 1: sentiment = "Bullish"
        elif score < -1: sentiment = "Bearish"
        
        # Simple confidence calculation
        confidence = min(abs(score) * 15, 95) if count > 0 else 0
        
        return jsonify({
            "symbol": symbol,
            "sentiment": sentiment,
            "score": score,
            "confidence": f"{confidence}%",
            "articles_analyzed": count
        }), 200
    except Exception as e:
        print(f"Error analyzing sentiment for {symbol}: {e}")
        return jsonify({"message": "Error analyzing sentiment", "error": str(e)}), 500


# -------- AI PREDICTIONS (LSTM) --------

@app.route("/api/stocks/<symbol>/predict")
@jwt_required()
def predict(symbol):
    steps = int(request.args.get("days", 5)) # "days" here really means "steps"
    interval = request.args.get("interval", "1d")

    # Determine validation limits based on interval
    if interval == "1m":
         period_key = "1m"
         # fail if < 60 lookback + 10 buffer
         min_data_points = 75 
    elif interval == "5m":
         period_key = "5m"
         min_data_points = 75
    elif interval == "15m":
         period_key = "15m"
         min_data_points = 75
    else:
         period_key = "2y" # default for 1d
         min_data_points = 75

    try:
        # Fetch appropriate history
        hist = get_history(symbol, period_key)
    except Exception as e:
        print(f"Prediction Error (fetch): {e}")
        return jsonify({"predictions": [], "message": "Could not fetch history"}), 502

    if hist.empty:
         return jsonify({"predictions": [], "message": "No data found"}), 404

    # Get closing prices
    closes = hist["close"].astype(float).tolist()
    
    # Check if we have enough data (60 lookback + 10 min training)
    # We need at least look_back + 10
    if len(closes) < min_data_points:
        return jsonify({"message": f"Not enough historical data for {symbol} (need {min_data_points} points, got {len(closes)})", "predictions": []}), 400

    # Ensure steps is reasonable limit
    if steps > 60: steps = 60 # Allow more steps for intraday (1 hour)

    try:
        # Check if AI model is enabled
        if not HAS_LSTM:
             return jsonify({"message": "LSTM prediction module not loaded. Please check backend dependencies (TensorFlow).", "predictions": []}), 503

        # Use LSTM to predict sequence
        # This returns a list of N floats
        predicted_prices = predict_lstm(closes, days=steps)
        
        if predicted_prices is None or (isinstance(predicted_prices, dict) and "error" in predicted_prices):
             return jsonify({"message": "AI Prediction is currently unavailable", "predictions": []}), 503

    except Exception as e:
        print(f"LSTM Error: {e}")
        return jsonify({"message": f"AI Model Error: {str(e)}", "predictions": []}), 500

    # Construct response with dates/times
    # Get last date from hist
    last_date_val = hist.iloc[-1]["date"]
    
    # Ensure it's a datetime object
    if not isinstance(last_date_val, (dt.date, dt.datetime)):
        last_date_val = pd.to_datetime(last_date_val)

    # If pandas timestamp, convert to pydatetime
    if isinstance(last_date_val, pd.Timestamp):
        last_date_val = last_date_val.to_pydatetime()

    predictions = []
    # User requested "based on the present day"
    # Instead of continuing from the last historical date (which might be Friday),
    # we anchor the *labels* to the current moment so they appear as "future" predictions relative to now.
    current_date = dt.datetime.now()

    for i, price in enumerate(predicted_prices):
        if interval == "1m":
             current_date += dt.timedelta(minutes=1)
             date_str = current_date.strftime("%Y-%m-%d %H:%M")
        elif interval == "5m":
             current_date += dt.timedelta(minutes=5)
             date_str = current_date.strftime("%Y-%m-%d %H:%M")
        elif interval == "15m":
             current_date += dt.timedelta(minutes=15)
             date_str = current_date.strftime("%Y-%m-%d %H:%M")
        else:
             current_date += dt.timedelta(days=1)
             # Skip weekends for daily predictions
             while current_date.weekday() >= 5: # 5=Saturday, 6=Sunday
                 current_date += dt.timedelta(days=1)
                 
             date_str = current_date.strftime("%Y-%m-%d")

        predictions.append({
            "date": date_str,
            "predicted_close": price
        })
        
    # AI Confidence Score based on recent volatility
    import numpy as np
    recent_closes = closes[-30:] if len(closes) >= 30 else closes
    mean_price = np.mean(recent_closes)
    std_price = np.std(recent_closes)
    cov = std_price / mean_price if mean_price > 0 else 0
    # Map cov (e.g. 0.01 - 0.10) to confidence (95% - 50%)
    ai_confidence_score = max(40.0, min(95.0, 100.0 - (cov * 500)))
    ai_confidence_score = round(ai_confidence_score, 1)

    return jsonify({"predictions": predictions, "ai_confidence_score": ai_confidence_score}), 200


# -------- REPORTS SUMMARY --------

@app.route("/api/reports/summary")
@jwt_required()
def reports_summary():
    conn = get_db()
    cur = conn.cursor()
    cur.execute("SELECT COUNT(*) FROM users")
    total_users = cur.fetchone()[0]
    cur.close()
    conn.close()

    data = {
        "total_users": total_users,
        "popular_symbols": ["AAPL", "TSLA", "MSFT", "GOOGL"],
    }
    return jsonify(data)

# -------- USER PORTFOLIO REPORT --------

@app.route("/api/reports/portfolio", methods=["GET", "POST", "DELETE"])
@jwt_required()
def user_portfolio():
    user_id = int(get_jwt_identity())
    conn = get_db()
    cur = conn.cursor(dictionary=True)

    if request.method == "DELETE":
        data = request.get_json() or {}
        symbol = data.get("symbol")
        if not symbol:
            cur.close()
            conn.close()
            return jsonify({"message": "Symbol required"}), 400
        
        try:
            cur.execute("DELETE FROM user_stocks WHERE user_id = %s AND symbol = %s", (user_id, symbol.upper()))
            conn.commit()
            if cur.rowcount == 0:
                 return jsonify({"message": "Position not found"}), 404
            return jsonify({"message": "Deleted successfully"}), 200
        except Exception as e:
            conn.rollback()
            print(f"Error in deleting position: {e}")
            return jsonify({"message": "Failed to delete position"}), 500
        finally:
             if conn.is_connected():
                cur.close()
                conn.close()

    if request.method == "POST":
        data = request.get_json() or {}
        symbol = data.get("symbol")
        quantity = data.get("quantity")
        avg_price = data.get("avg_price")
        p_date = data.get("purchase_date") # YYYY-MM-DD

        if not symbol or not quantity or not avg_price:
            return jsonify({"message": "Symbol, quantity, and avg_price required"}), 400

        # Optional: Fetch latest price content
        latest_price = avg_price
        
        try:
            cur.execute(
                """
                INSERT INTO user_stocks (user_id, symbol, quantity, avg_price, latest_price, purchase_date)
                VALUES (%s, %s, %s, %s, %s, %s)
                """,
                (user_id, symbol.upper(), quantity, avg_price, latest_price, p_date)
            )
            conn.commit()
            return jsonify({"message": "Added successfully"}), 201
        except Exception as e:
            conn.rollback()
            print(f"Error in adding position: {e}")
            return jsonify({"message": "Failed to add position"}), 500
        finally:
            cur.close()
            conn.close()

    # GET
    # 1. Fetch all user symbols
    cur.execute("SELECT id, symbol FROM user_stocks WHERE user_id = %s", (user_id,))
    stocks = cur.fetchall()

    if stocks:
        # 2. Get unique symbols to minimize API calls
        unique_symbols = list(set(s["symbol"] for s in stocks))
        
        # 3. Fetch current prices
        # We can use yf.download for bulk, or Ticker for individuals.
        # Bulk is faster.
        try:
            # period='1d' is enough to get latest close/current
            # yfinance returns a DataFrame with columns MultiIndex (Price, Ticker) or just Price if 1 ticker
            # We need to handle this carefully.
            
            # Using Ticker.info or history for each might be safer but slower. 
            # Let's simple loop for now as it's more robust for various formats or just use download properly.
            
            current_prices = {}
            # Batch download is tricky with yfinance recently (column formatting changed).
            # Let's do a simple loop for reliability first, or try-catch batch.
            
            # Optimization: 
            # If unique_symbols is large, batch is better.
            # let's try batch download
            import yfinance as yf # ensure imported
            
            batch_data = yf.download(unique_symbols, period="1d", progress=False)
            
            # Parse batch data
            for sym in unique_symbols:
                price = 0.0
                try:
                    # If simplified (1 ticker), columns are just Open, Close...
                    if len(unique_symbols) == 1:
                         # Access last row 'Close'
                         price = float(batch_data["Close"].iloc[-1])
                    else:
                         # MultiIndex: (Price, Ticker) -> ('Close', 'AAPL')
                         # Check if 'Close' is level 0 or level 1
                         if isinstance(batch_data.columns, pd.MultiIndex):
                             try:
                                 price = float(batch_data["Close"][sym].iloc[-1])
                             except:
                                 # Fallback if structure is different
                                 pass
                except Exception:
                    pass
                
                # Validation
                if price > 0:
                    current_prices[sym] = price

            # 4. Update DB
            for sym, price in current_prices.items():
                cur.execute(
                    "UPDATE user_stocks SET latest_price = %s WHERE user_id = %s AND symbol = %s",
                    (price, user_id, sym)
                )
            conn.commit()

        except Exception as e:
            print(f"Error updating portfolio prices: {e}")
            # Continue to show old prices if update fails

    # 5. Retrieve Updated Data
    cur.execute(
        """
        SELECT
            id,
            symbol,
            quantity,
            avg_price,
            latest_price,
            purchase_date,
            latest_price * quantity AS current_value,
            (latest_price - avg_price) * quantity AS profit_loss, 
            latest_price - avg_price AS change_abs_unit,
            (latest_price - avg_price) / avg_price * 100 AS change_pct
        FROM user_stocks
        WHERE user_id = %s
        ORDER BY change_pct DESC
        """,
        (user_id,),
    )
    rows = cur.fetchall()
    
    # Cast decimals to float for JSON serialization
    safe_rows = []
    for r in rows:
        r["avg_price"] = float(r["avg_price"] or 0)
        r["latest_price"] = float(r["latest_price"] or 0)
        r["current_value"] = float(r["current_value"] or 0)
        r["profit_loss"] = float(r["profit_loss"] or 0)
        r["change_abs_unit"] = float(r["change_abs_unit"] or 0)
        r["change_pct"] = float(r["change_pct"] or 0)
        safe_rows.append(r)

    total_value = sum(r["current_value"] for r in safe_rows) if safe_rows else 0
    total_invested = sum(r["quantity"] * r["avg_price"] for r in safe_rows) if safe_rows else 0
    
    # Fetch user wallet
    cur.execute("SELECT wallet_balance FROM users WHERE id = %s", (user_id,))
    user_row = cur.fetchone()
    # Handle case where user_row might be None (though unlikely with token)
    wallet_balance = float(user_row["wallet_balance"] or 0) if user_row else 0.0

    cur.close()
    conn.close()
    return jsonify(
        {
            "total_value": float(total_value),
            "total_invested": float(total_invested),
            "wallet_balance": wallet_balance,
            "positions": safe_rows,
        }
    )


# -------- TRADING ENGINE (GAMIFICATION) --------


@app.route("/api/trade/buy", methods=["POST"])
@jwt_required()
def trade_buy():
    user_id = int(get_jwt_identity())
    data = request.get_json() or {}
    symbol = data.get("symbol")
    quantity = data.get("quantity")

    if not symbol or not quantity or int(quantity) <= 0:
        return jsonify({"message": "Invalid symbol or quantity"}), 400
    
    quantity = int(quantity)
    symbol = symbol.upper().strip()

    # 1. Get Live Price
    try:
        df = get_history(symbol, "1d")
        if df.empty:
             return jsonify({"message": "Could not fetch live price"}), 400
        current_price = float(df.iloc[-1]["close"])
    except Exception as e:
        return jsonify({"message": f"Error fetching price: {str(e)}"}), 500

    # 2. Currency Conversion
    # Default wallet is USD. If stock is INR, convert cost to USD.
    is_inr = symbol.endswith(".NS") or symbol.endswith(".BO")
    exchange_rate = 84.0 if is_inr else 1.0 # 1 USD = 84 INR
    
    # Cost in Stock Currency
    total_cost_native = current_price * quantity
    
    # Cost in Wallet Currency (USD)
    total_cost_usd = total_cost_native / exchange_rate

    conn = get_db()
    cur = conn.cursor(dictionary=True)

    try:
        # 3. Check Balance
        cur.execute("SELECT wallet_balance FROM users WHERE id = %s", (user_id,))
        user = cur.fetchone()
        if not user:
            return jsonify({"message": "User not found"}), 404
            
        balance = float(user["wallet_balance"] or 0)
        
        if balance < total_cost_usd:
            return jsonify({"message": f"Insufficient funds. Cost: ${total_cost_usd:.2f}, Balance: ${balance:.2f}"}), 400

        # 4. Execute Trade
        # Deduct Balance (USD)
        new_balance = balance - total_cost_usd
        cur.execute("UPDATE users SET wallet_balance = %s WHERE id = %s", (new_balance, user_id))

        # Add Stock to Portfolio
        cur.execute("SELECT id, quantity, avg_price FROM user_stocks WHERE user_id = %s AND symbol = %s", (user_id, symbol))
        existing = cur.fetchone()

        if existing:
            new_qty = existing["quantity"] + quantity
            # Update Avg Price (Weighted Average in Native Currency)
            old_total_val = existing["quantity"] * float(existing["avg_price"])
            new_total_val = old_total_val + total_cost_native
            new_avg = new_total_val / new_qty
            
            cur.execute(
                "UPDATE user_stocks SET quantity = %s, avg_price = %s, latest_price = %s WHERE id = %s",
                (new_qty, new_avg, current_price, existing["id"])
            )
        else:
            cur.execute(
                "INSERT INTO user_stocks (user_id, symbol, quantity, avg_price, latest_price, purchase_date) VALUES (%s, %s, %s, %s, %s, %s)",
                (user_id, symbol, quantity, current_price, current_price, dt.date.today())
            )

        # Log Transaction
        # Store Price/Total in Native Currency (or maybe USD? Let's store Native and add a 'currency' column later if needed.
        # For now, let's store Native so user sees history in ₹)
        cur.execute(
            """
            INSERT INTO transactions (user_id, symbol, type, quantity, price, total_amount)
            VALUES (%s, %s, 'BUY', %s, %s, %s)
            """,
            (user_id, symbol, quantity, current_price, total_cost_native)
        )

        conn.commit()
        return jsonify({
            "message": f"Bought {quantity} {symbol} @ {current_price:.2f}",
            "new_balance": new_balance
        }), 200

    except Exception as e:
        conn.rollback()
        print(f"Trade Error: {e}")
        return jsonify({"message": "Trade failed"}), 500
    finally:
        cur.close()
        conn.close()



@app.route("/api/trade/sell", methods=["POST"])
@jwt_required()
def trade_sell():
    user_id = int(get_jwt_identity())
    data = request.get_json() or {}
    symbol = data.get("symbol")
    quantity = data.get("quantity")

    if not symbol or not quantity or int(quantity) <= 0:
        return jsonify({"message": "Invalid symbol or quantity"}), 400
    
    quantity = int(quantity)
    symbol = symbol.upper().strip()

    # 1. Get Live Price
    try:
        df = get_history(symbol, "1d")
        if df.empty:
             return jsonify({"message": "Could not fetch live price"}), 400
        current_price = float(df.iloc[-1]["close"])
    except Exception as e:
        return jsonify({"message": f"Error fetching price: {str(e)}"}), 500

    # 2. Currency Conversion
    is_inr = symbol.endswith(".NS") or symbol.endswith(".BO")
    exchange_rate = 84.0 if is_inr else 1.0 # 1 USD = 84 INR
    
    total_sale_value_native = current_price * quantity
    total_sale_value_usd = total_sale_value_native / exchange_rate

    conn = get_db()
    cur = conn.cursor(dictionary=True)

    try:
        # 3. Check Holdings
        cur.execute("SELECT id, quantity, avg_price FROM user_stocks WHERE user_id = %s AND symbol = %s", (user_id, symbol))
        existing = cur.fetchone()
        
        if not existing or existing["quantity"] < quantity:
            return jsonify({"message": "Insufficient shares to sell"}), 400

        # 4. Execute Trade
        # Update Holdings
        new_qty = existing["quantity"] - quantity
        if new_qty == 0:
            cur.execute("DELETE FROM user_stocks WHERE id = %s", (existing["id"],))
        else:
            cur.execute(
                "UPDATE user_stocks SET quantity = %s, latest_price = %s WHERE id = %s",
                (new_qty, current_price, existing["id"])
            )

        # Add Balance (USD)
        cur.execute("UPDATE users SET wallet_balance = wallet_balance + %s WHERE id = %s", (total_sale_value_usd, user_id))

        # Log Transaction
        cur.execute(
            """
            INSERT INTO transactions (user_id, symbol, type, quantity, price, total_amount)
            VALUES (%s, %s, 'SELL', %s, %s, %s)
            """,
            (user_id, symbol, quantity, current_price, total_sale_value_native)
        )

        # Fetch new balance for return
        cur.execute("SELECT wallet_balance FROM users WHERE id = %s", (user_id,))
        new_bal = cur.fetchone()["wallet_balance"]

        conn.commit()
        return jsonify({
            "message": f"Sold {quantity} {symbol} @ {current_price:.2f}",
            "new_balance": float(new_bal)
        }), 200

    except Exception as e:
        conn.rollback()
        print(f"Trade Error: {e}")
        return jsonify({"message": "Trade failed"}), 500
    finally:
        cur.close()
        conn.close()





@app.route("/api/reports/transactions", methods=["GET"])
@jwt_required()
def get_user_transactions():
    user_id = int(get_jwt_identity())
    conn = get_db()
    cur = conn.cursor(dictionary=True)
    
    try:
        # Fetch transactions
        # Assuming table has: id, user_id, symbol, type, quantity, price, total_amount, timestamp
        cur.execute("""
            SELECT id, symbol, type, quantity, price, total_amount, timestamp 
            FROM transactions 
            WHERE user_id = %s 
            ORDER BY timestamp DESC 
            LIMIT 50
        """, (user_id,))
        
        txs = cur.fetchall()
        
        # Format timestamp and cast numbers
        safe_txs = []
        for t in txs:
            if isinstance(t.get("timestamp"), (dt.date, dt.datetime)):
                t["timestamp"] = t["timestamp"].strftime("%Y-%m-%d %H:%M:%S")
            t["price"] = float(t.get("price") or 0)
            t["total_amount"] = float(t.get("total_amount") or 0)
            safe_txs.append(t)
            
        return jsonify({"transactions": safe_txs}), 200
        
    except Exception as e:
        print(f"Error fetching transactions: {e}")
        return jsonify({"transactions": [], "message": "Failed to load transactions"}), 500
    finally:
        cur.close()
        conn.close()


@app.route("/api/reports/morning-brief", methods=["GET"])
@jwt_required()
def morning_brief():
    user_id = int(get_jwt_identity())
    conn = get_db()
    cur = conn.cursor(dictionary=True)

    try:
        # 1. Fetch User Name
        cur.execute("SELECT name FROM users WHERE id = %s", (user_id,))
        user = cur.fetchone()
        user_name = user["name"] if user else "Trader"

        # 2. Fetch Portfolio Summary
        # Note: user_portfolio logic already handles price updates, 
        # but for a quick brief, we can just read the latest stored values.
        cur.execute(
            """
            SELECT 
                symbol, quantity, avg_price, latest_price,
                (latest_price - avg_price) * quantity AS pl
            FROM user_stocks 
            WHERE user_id = %s
            """, 
            (user_id,)
        )
        stocks = cur.fetchall()

        total_pl = 0.0
        top_performer = {"symbol": "N/A", "pl": -float('inf')}
        worst_performer = {"symbol": "N/A", "pl": float('inf')}

        if stocks:
            for s in stocks:
                pl = float(s["pl"] or 0)
                total_pl += pl
                if pl > top_performer["pl"]:
                    top_performer = {"symbol": s["symbol"], "pl": pl}
                if pl < worst_performer["pl"]:
                    worst_performer = {"symbol": s["symbol"], "pl": pl}
            
            # Reset if no meaningful data
            if top_performer["symbol"] == "N/A": top_performer = None
            if worst_performer["symbol"] == "N/A": worst_performer = None
        else:
            top_performer = None
            worst_performer = None

        # 3. Market Sentiment (General)
        # Using SENSEX as a proxy for India market
        market_trend = "Neutral"
        try:
            mkt = yf.Ticker("^BSESN")
            mkt_hist = mkt.history(period="1d")
            if not mkt_hist.empty:
                # Simple logic: positive change today
                open_p = mkt_hist["Open"].iloc[0]
                close_p = mkt_hist["Close"].iloc[0]
                pct = ((close_p - open_p) / open_p) * 100
                if pct > 0.3: market_trend = "Bullish"
                elif pct < -0.3: market_trend = "Bearish"
        except: pass

        # 4. Top Market News
        market_news = []
        try:
            mkt_news = yf.Ticker("^NSEI").news[:3] # Get top 3 news
            for n in mkt_news:
                content = n.get("content", n) # Handle both old and new yfinance formats
                market_news.append({
                    "title": content.get("title", "No Title"),
                    "publisher": content.get("provider", {}).get("displayName", "Yahoo Finance"),
                    "link": content.get("clickThroughUrl", {}).get("url") or content.get("canonicalUrl", {}).get("url") or "#"
                })
        except: pass

        brief = {
            "user_name": user_name,
            "portfolio_status": "Up" if total_pl >= 0 else "Down",
            "total_pnl": round(total_pl, 2),
            "top_performer": top_performer,
            "worst_performer": worst_performer,
            "market_trend": market_trend,
            "market_news": market_news,
            "date": dt.date.today().strftime("%B %d, %Y")
        }

        return jsonify(brief), 200

    except Exception as e:
        print(f"Morning Brief Error: {e}")
        return jsonify({"message": "Failed to generate brief"}), 500
    finally:
        cur.close()
        conn.close()


# -------- ADMIN SYSTEM REPORT --------
@app.route("/api/admin/system-stats", methods=["GET"])
@admin_required
def get_system_stats():
    conn = get_db()
    cur = conn.cursor(dictionary=True)
    
    try:
        # 1. Total Users
        cur.execute("SELECT COUNT(*) as count FROM users")
        total_users = cur.fetchone()["count"]
        
        # 2. New Users Today (Assuming id is somewhat chronological or created_at exists, 
        # but since we don't have created_at, we might skip "Today" or just return total for now.
        # Let's check schema... users table has id, name, email, password, role. No created_at.
        # We will just return Total for now.)
        new_users_today = 0 
        
        # 3. Total Stocks Tracked (watchlists)
        # We don't have a watchlist table yet in this context? 
        # Ah, we have 'user_stocks' which is the portfolio. Let's count total rows there.
        cur.execute("SELECT COUNT(*) as count FROM user_stocks")
        total_stocks_tracked = cur.fetchone()["count"]
        
        # 4. Most Popular Stock
        cur.execute("""
            SELECT symbol, COUNT(*) as freq 
            FROM user_stocks 
            GROUP BY symbol 
            ORDER BY freq DESC 
            LIMIT 1
        """)
        pop_stock_row = cur.fetchone()
        most_popular_stock = pop_stock_row["symbol"] if pop_stock_row else "N/A"
        
        # 5. Message Stats
        # We need a messages table. Did we create it in a previous task? 
        # The user mentioned "User Messages" page exists, so table must exist.
        # Let's check context... yes, 'messages' table exists.
        cur.execute("SELECT COUNT(*) as count FROM messages")
        total_messages = cur.fetchone()["count"]
        
        # Unread messages? Table schema might not have 'is_read'.
        # Let's assume just total for now.
        
        return jsonify({
            "total_users": total_users,
            "new_users_today": new_users_today, # Placeholder
            "total_stocks_tracked": total_stocks_tracked,
            "most_popular_stock": most_popular_stock,
            "total_messages": total_messages
        })
        
    except Exception as e:
        print(f"Error fetching system stats: {e}")
        return jsonify({"error": "Failed to fetch stats"}), 500
    finally:
        cur.close()
        conn.close()

# -------- MARKET ANALYTICS (PHASE 3) --------

@app.route("/api/market/gainers-losers", methods=["GET"])
def market_gainers_losers():
    tickers = ["AAPL", "MSFT", "GOOGL", "AMZN", "TSLA", "META", "NVDA", "RELIANCE.NS", "TCS.NS", "INFY.NS", "HDFCBANK.NS", "ITC.NS"]
    try:
        data = yf.download(tickers, period="5d", progress=False)
        results = []
        is_multi = isinstance(data.columns, pd.MultiIndex)
        
        for sym in tickers:
            try:
                if is_multi:
                    if "Close" in data.columns.get_level_values(0):
                        cols = data["Close"]
                    else:
                        cols = data.xs("Close", level=1, axis=1)
                    if sym in cols:
                        closes = cols[sym]
                    else:
                        continue
                else:
                    closes = data["Close"]

                closes = closes.dropna()
                if len(closes) >= 2:
                    current = float(closes.iloc[-1])
                    prev = float(closes.iloc[-2])
                    if prev > 0:
                        pct = ((current - prev)/prev) * 100
                        results.append({"symbol": sym, "price": current, "change_pct": pct})
            except Exception as e:
                pass
                
        results.sort(key=lambda x: x["change_pct"], reverse=True)
        top_gainers = results[:5]
        top_losers = results[-5:]
        top_losers.sort(key=lambda x: x["change_pct"])
        
        return jsonify({"gainers": top_gainers, "losers": top_losers}), 200

    except Exception as e:
        print(f"Error fetching gainers/losers: {e}")
        return jsonify({"message": "Failed to fetch market data", "error": str(e)}), 500


@app.route("/api/market/unusual-volume", methods=["GET"])
def unusual_volume():
    tickers = ["AAPL", "MSFT", "GOOGL", "AMZN", "TSLA", "META", "NVDA", "RELIANCE.NS", "TCS.NS", "INFY.NS", "HDFCBANK.NS", "ITC.NS"]
    try:
        data = yf.download(tickers, period="1mo", progress=False)
        results = []
        is_multi = isinstance(data.columns, pd.MultiIndex)
        for sym in tickers:
            try:
                if is_multi:
                    if "Volume" in data.columns.get_level_values(0):
                        cols = data["Volume"]
                    else:
                        cols = data.xs("Volume", level=1, axis=1)
                    if sym in cols:
                        vols = cols[sym]
                    else:
                        continue
                else:
                    vols = data["Volume"]
                
                vols = vols.dropna()
                if len(vols) > 5:
                    avg_vol = vols.iloc[:-1].mean()
                    today_vol = vols.iloc[-1]
                    if avg_vol > 0 and today_vol > (avg_vol * 1.5):
                        results.append({
                            "symbol": sym,
                            "today_volume": int(today_vol),
                            "avg_volume": int(avg_vol),
                            "ratio": round(today_vol / avg_vol, 2)
                        })
            except:
                pass
        
        results.sort(key=lambda x: x["ratio"], reverse=True)
        return jsonify({"alerts": results}), 200
    except Exception as e:
        print(f"Error fetching unusual volume: {e}")
        return jsonify({"message": "Failed to fetch volume data"}), 500


@app.route("/api/market/sector-heatmap", methods=["GET"])
def sector_heatmap():
    sectors = {
        "Technology": ["AAPL", "MSFT", "GOOGL", "NVDA", "TCS.NS", "INFY.NS"],
        "Consumer": ["AMZN", "TSLA", "ITC.NS", "TITAN.NS"],
        "Financial": ["JPM", "V", "HDFCBANK.NS", "ICICIBANK.NS", "SBIN.NS"],
        "Energy": ["XOM", "CVX", "RELIANCE.NS", "ONGC.NS", "COALINDIA.NS"]
    }
    all_tickers = []
    for s in sectors.values(): all_tickers.extend(s)
    
    try:
        data = yf.download(all_tickers, period="5d", progress=False)
        is_multi = isinstance(data.columns, pd.MultiIndex)
        
        results = []
        for sector_name, syms in sectors.items():
            sector_pcts = []
            for sym in syms:
                try:
                    if is_multi:
                        if "Close" in data.columns.get_level_values(0):
                            cols = data["Close"]
                        else:
                            cols = data.xs("Close", level=1, axis=1)
                        if sym in cols:
                            closes = cols[sym]
                        else:
                            continue
                    else:
                        continue
                    
                    closes = closes.dropna()
                    if len(closes) >= 2:
                        current = float(closes.iloc[-1])
                        prev = float(closes.iloc[-2])
                        if prev > 0:
                            sector_pcts.append((current - prev) / prev * 100)
                except:
                    pass
            
            avg_pct = sum(sector_pcts) / len(sector_pcts) if sector_pcts else 0
            results.append({
                "sector": sector_name,
                "performance": round(avg_pct, 2)
            })
            
        return jsonify({"heatmap": results}), 200
    except Exception as e:
        print(f"Error fetching sector heatmap: {e}")
        return jsonify({"message": "Failed to fetch sector data"}), 500


# -------- PORTFOLIO ANALYTICS (PHASE 3) --------

@app.route("/api/portfolio/analytics", methods=["GET"])
@jwt_required()
def portfolio_analytics():
    user_id = int(get_jwt_identity())
    conn = get_db()
    cur = conn.cursor(dictionary=True)
    
    try:
        cur.execute("""
            SELECT symbol, quantity, avg_price, latest_price 
            FROM user_stocks 
            WHERE user_id = %s
        """, (user_id,))
        stocks = cur.fetchall()
        
        total_invested = 0.0
        total_current_value = 0.0
        details = []
        
        for s in stocks:
            inv = float(s["quantity"] * float(s["avg_price"]))
            cur_val = float(s["quantity"] * float(s["latest_price"]))
            total_invested += inv
            total_current_value += cur_val
            
            details.append({
                "symbol": s["symbol"],
                "invested": inv,
                "current_val": cur_val,
                "profit_loss": cur_val - inv
            })
            
        allocation = []
        for d in details:
            if total_current_value > 0:
                pct = (d["current_val"] / total_current_value) * 100
                allocation.append({
                    "symbol": d["symbol"],
                    "value": round(d["current_val"], 2),
                    "percentage": round(pct, 2)
                })
                
        if details:
            best = max(details, key=lambda x: x["profit_loss"])
            worst = min(details, key=lambda x: x["profit_loss"])
        else:
            best = None
            worst = None
            
        diversity_score = min(len(details) * 20, 100) if details else 0
        
        return jsonify({
            "total_invested": round(total_invested, 2),
            "total_current_value": round(total_current_value, 2),
            "total_profit_loss": round(total_current_value - total_invested, 2),
            "allocation": sorted(allocation, key=lambda x: x["percentage"], reverse=True),
            "best_performer": best,
            "worst_performer": worst,
            "diversity_score": diversity_score
        }), 200
        
    except Exception as e:
        print(f"Error portfolio analytics: {e}")
        return jsonify({"message": "Failed to load analytics"}), 500
    finally:
        cur.close()
        conn.close()

@app.route("/")
def home():
    return "Stock Price Prediction Backend Running"



@app.route("/api/wallet/reset", methods=["POST"])
@jwt_required()
def reset_balance():
    user_id = int(get_jwt_identity())
    conn = get_db()
    cur = conn.cursor()
    
    try:
        # Reset to 100,000
        cur.execute("UPDATE users SET wallet_balance = 100000.0 WHERE id = %s", (user_id,))
        conn.commit()
        return jsonify({"message": "Wallet balance reset to $100,000.00", "new_balance": 100000.0}), 200
    except Exception as e:
        conn.rollback()
        print(f"Balance reset error: {e}")
        return jsonify({"message": "Failed to reset balance"}), 500
    finally:
        cur.close()
        conn.close()



@app.route("/api/market/ticker", methods=["GET"])
def get_market_ticker():
    """
    Fetches real-time prices for major indices and assets for the UI ticker.
    Matches the user's provided design image: SENSEX, NIFTY 50, GOLD 22K (1G), 
    SILVER (1KG), PETROL, DIESEL, CRUDE OIL, USD.
    """
    assets = [
        {"symbol": "^BSESN", "label": "SENSEX", "currency": "₹"},
        {"symbol": "^NSEI", "label": "NIFTY 50", "currency": "₹"},
        {"symbol": "GC=F", "label": "GOLD 22K (1G)", "currency": "₹", "type": "gold"},
        {"symbol": "SI=F", "label": "SILVER (1KG)", "currency": "₹", "type": "silver"},
        {"static": True, "label": "PETROL", "value": 103.54, "currency": "₹", "change": 0.12, "pct": 0.11},
        {"static": True, "label": "DIESEL", "value": 90.03, "currency": "₹", "change": -0.05, "pct": -0.06},
        {"symbol": "BZ=F", "label": "CRUDE OIL", "currency": "$"},
        {"symbol": "USDINR=X", "label": "USD", "currency": "₹"},
    ]

    results = []
    try:
        # Get USD/INR rate first for conversion
        try:
            inr_ticker = yf.Ticker("USDINR=X")
            inr_rate = float(inr_ticker.fast_info.last_price)
        except:
            inr_rate = 83.0 # Fallback

        for asset in assets:
            if asset.get("static"):
                results.append({
                    "label": asset["label"],
                    "value": asset["value"],
                    "currency": asset["currency"],
                    "change": asset["change"],
                    "pct": asset["pct"]
                })
                continue

            ticker = yf.Ticker(asset["symbol"])
            # Try 2d first, but if market was closed (weekend/holiday), we might need 5d to see a "previous" close
            hist = ticker.history(period="2d")
            if len(hist) < 2:
                hist = ticker.history(period="5d")
            
            if len(hist) >= 2:
                current_price = float(hist["Close"].iloc[-1])
                prev_price = float(hist["Close"].iloc[-2])
                change = current_price - prev_price
                pct = (change / prev_price) * 100
            elif len(hist) == 1:
                current_price = float(hist["Close"].iloc[-1])
                # Try to get previousClose from info as backup
                try:
                    prev_price = float(ticker.info.get("previousClose", current_price))
                except:
                    prev_price = current_price
                change = current_price - prev_price
                pct = ((change / prev_price) * 100) if prev_price != 0 else 0
            else:
                try:
                    # Final fallback to fast_info
                    current_price = float(ticker.fast_info.last_price)
                    prev_price = float(ticker.fast_info.previous_close)
                    change = current_price - prev_price
                    pct = ((change / prev_price) * 100) if prev_price != 0 else 0
                except:
                    current_price, change, pct = 0.0, 0.0, 0.0

            # Conversion Logic for Metals
            if asset.get("type") == "gold":
                # GC=F is USD/oz. 1 oz = 31.1035g.
                # Gold 22K (1g) = (USD_per_oz / 31.1035) * INR_Rate * 0.916
                current_price = (current_price / 31.1035) * inr_rate * 0.916
                change = (change / 31.1035) * inr_rate * 0.916
            elif asset.get("type") == "silver":
                # SI=F is USD/oz. Convert to INR/1kg.
                current_price = (current_price / 31.1035) * inr_rate * 1000
                change = (change / 31.1035) * inr_rate * 1000

            results.append({
                "label": asset["label"],
                "value": round(current_price, 2),
                "currency": asset["currency"],
                "change": round(change, 2),
                "pct": pct
            })

        return jsonify(results), 200
    except Exception as e:
        print(f"Ticker data error: {e}")
        return jsonify([]), 200


# -------- STRATEGY & FINANCIAL MODELING (PHASE 4) --------

@app.route("/api/backtest", methods=["POST"])
@jwt_required()
def backtest_strategy():
    data = request.get_json() or {}
    symbol = data.get("symbol", "AAPL")
    short_window = int(data.get("short_window", 20))
    long_window = int(data.get("long_window", 50))
    initial_capital = float(data.get("initial_capital", 10000.0))
    
    try:
        import numpy as np
        df = get_history(symbol, "1y")
        if df.empty:
            return jsonify({"message": "No data found for backtest"}), 404
            
        df['short_mavg'] = df['close'].rolling(window=short_window, min_periods=1).mean()
        df['long_mavg'] = df['close'].rolling(window=long_window, min_periods=1).mean()
        
        # Signal generation
        df['signal'] = 0.0
        # numpy where isn't ideal here for slices, let's use pandas directly
        df['signal'] = np.where(df['short_mavg'] > df['long_mavg'], 1.0, 0.0)
        # Apply only after long_window
        df.loc[:df.index[min(long_window, len(df)-1)], 'signal'] = 0.0
        
        df['positions'] = df['signal'].diff()
        
        # Portfolio calculation
        capital = initial_capital
        shares = 0
        portfolio_history = []
        
        for idx, row in df.iterrows():
            price = float(row['close'])
            pos_change = row.get('positions', 0.0)
            if pd.isna(pos_change): pos_change = 0.0
            
            if pos_change == 1.0 and capital >= price:  # Buy signal
                shares_bought = capital // price
                capital -= shares_bought * price
                shares += shares_bought
            elif pos_change == -1.0 and shares > 0:  # Sell signal
                capital += shares * price
                shares = 0
                
            total_value = capital + (shares * price)
            
            # format date string safely
            date_val = row['date']
            if isinstance(date_val, (dt.date, dt.datetime)):
                date_str = date_val.strftime("%Y-%m-%d")
            else:
                date_str = str(date_val)[:10]
                
            portfolio_history.append({
                "date": date_str,
                "price": price,
                "portfolio_value": round(total_value, 2),
                "signal": pos_change
            })
            
        final_value = portfolio_history[-1]["portfolio_value"] if portfolio_history else initial_capital
        total_return_pct = ((final_value - initial_capital) / initial_capital) * 100 if initial_capital > 0 else 0
        
        return jsonify({
            "symbol": symbol,
            "initial_capital": initial_capital,
            "final_value": round(final_value, 2),
            "total_return_pct": round(total_return_pct, 2),
            "history": portfolio_history,
            "windows": {"short": short_window, "long": long_window}
        }), 200

    except Exception as e:
        print(f"Backtest Error: {e}")
        return jsonify({"message": "Backtest failed", "error": str(e)}), 500

@app.route("/api/valuation/<symbol>", methods=["GET"])
@jwt_required()
def get_valuation(symbol):
    try:
        ticker = yf.Ticker(symbol)
        info = ticker.info
        
        current_price = info.get("currentPrice") or info.get("regularMarketPrice")
        eps = info.get("trailingEps")
        pe_ratio = info.get("trailingPE")
        growth_rate = info.get("revenueGrowth", 0.05)
        
        if not current_price or not eps:
            return jsonify({
                "symbol": symbol,
                "message": "Insufficient fundamental data for intrinsic valuation.",
                "data_available": False
            }), 200
            
        g = growth_rate * 100 if growth_rate else 5.0
        g = max(2.0, g) # minimum 2% assumption
        
        # Simplified Graham Formula: V = EPS * (8.5 + 2g) * 4.4 / Y 
        intrinsic_value = eps * (8.5 + 2 * g)
        intrinsic_value = max(0, intrinsic_value)
        
        margin_of_safety = ((intrinsic_value - current_price) / intrinsic_value) * 100 if intrinsic_value > 0 else 0
        sentiment = "Undervalued" if current_price < intrinsic_value else "Overvalued"
        
        return jsonify({
            "symbol": symbol,
            "current_price": current_price,
            "intrinsic_value": round(intrinsic_value, 2),
            "margin_of_safety": round(margin_of_safety, 2),
            "sentiment": sentiment,
            "eps": eps,
            "pe_ratio": pe_ratio,
            "growth_rate_pct": round(g, 2)
        }), 200
        
    except Exception as e:
        print(f"Valuation Error: {e}")
        return jsonify({"message": "Valuation computation failed", "error": str(e)}), 500

@app.route("/api/portfolio/rebalance", methods=["GET"])
@jwt_required()
def portfolio_rebalance():
    user_id = int(get_jwt_identity())
    conn = get_db()
    cur = conn.cursor(dictionary=True)
    
    try:
        cur.execute("SELECT symbol, quantity, latest_price FROM user_stocks WHERE user_id = %s", (user_id,))
        stocks = cur.fetchall()
        
        if len(stocks) < 2:
            return jsonify({"message": "Need at least 2 stocks in portfolio to calculate optimal rebalancing.", "rebalance_targets": []}), 200
            
        symbols = [s["symbol"] for s in stocks]
        current_allocations = {}
        total_value = sum(float(s["quantity"]) * float(s["latest_price"]) for s in stocks)
        
        for s in stocks:
            val = float(s["quantity"]) * float(s["latest_price"])
            current_allocations[s["symbol"]] = val / total_value if total_value > 0 else 0
            
        data = yf.download(symbols, period="3mo", progress=False)
        is_multi = isinstance(data.columns, pd.MultiIndex)
        
        prices_df = pd.DataFrame()
        for sym in symbols:
            try:
                if is_multi:
                    if "Close" in data.columns.get_level_values(0):
                        prices_df[sym] = data.xs("Close", level=0, axis=1)[sym]
                    else:
                        prices_df[sym] = data.xs("Close", level=1, axis=1)[sym]
                else:
                    if len(symbols) == 1:
                        prices_df[sym] = data["Close"]
            except:
                pass
                
        prices_df = prices_df.dropna()
        if prices_df.empty or len(prices_df.columns) < 2:
            return jsonify({"message": "Not enough historical data to compute MPT.", "rebalance_targets": []}), 400
            
        returns = prices_df.pct_change().dropna()
        vols = returns.std()
        inv_vols = 1.0 / vols
        target_weights = inv_vols / inv_vols.sum()
        
        rebalance_targets = []
        for sym in prices_df.columns:
            current_w = current_allocations.get(sym, 0)
            target_w = target_weights[sym]
            diff = target_w - current_w
            action = "BUY" if diff > 0.01 else "SELL" if diff < -0.01 else "HOLD"
            trade_value = abs(diff) * total_value
            
            rebalance_targets.append({
                "symbol": sym,
                "current_weight_pct": round(current_w * 100, 2),
                "target_weight_pct": round(target_w * 100, 2),
                "action": action,
                "trade_value": round(trade_value, 2)
            })
            
        return jsonify({
            "total_portfolio_value": round(total_value, 2),
            "rebalance_targets": rebalance_targets,
            "methodology": "Inverse Volatility (Risk Parity)"
        }), 200

    except Exception as e:
        print(f"Rebalance Error: {e}")
        return jsonify({"message": "Rebalancing failed", "error": str(e)}), 500
    finally:
        cur.close()
        conn.close()

@app.route("/api/market/compare", methods=["POST"])
@jwt_required()
def compare_stocks():
    data = request.get_json() or {}
    symbols = data.get("symbols", [])
    if len(symbols) < 2:
        return jsonify({"message": "Please provide at least 2 symbols to compare."}), 400
        
    try:
        comparison_data = []
        hist = yf.download(symbols, period="1mo", progress=False)
        is_multi = isinstance(hist.columns, pd.MultiIndex)
        
        for sym in symbols:
            ticker = yf.Ticker(sym)
            info = ticker.info
            
            chart_data = []
            try:
                if is_multi:
                    if "Close" in hist.columns.get_level_values(0):
                        cols = hist["Close"]
                    else:
                        cols = hist.xs("Close", level=1, axis=1)
                    if sym in cols:
                        prices = cols[sym].dropna()
                else:
                    prices = hist["Close"].dropna()
                    
                if not prices.empty:
                    base_price = float(prices.iloc[0])
                    for date, price in prices.items():
                        pct_change = ((float(price) - base_price) / base_price) * 100
                        
                        date_str = date.strftime("%Y-%m-%d") if isinstance(date, (dt.date, dt.datetime)) else str(date)[:10]
                        chart_data.append({
                            "date": date_str,
                            "pct_change": round(pct_change, 2),
                            "price": round(float(price), 2)
                        })
            except Exception as e:
                print(f"Error processing chart for {sym}: {e}")
                pass
                
            comparison_data.append({
                "symbol": sym,
                "name": info.get("shortName", sym),
                "market_cap": info.get("marketCap", 0),
                "pe_ratio": info.get("trailingPE", "N/A"),
                "dividend_yield": info.get("dividendYield", 0) * 100 if info.get("dividendYield") else 0,
                "beta": info.get("beta", "N/A"),
                "revenue_growth": info.get("revenueGrowth", "N/A"),
                "chart": chart_data
            })
            
        return jsonify({"comparison": comparison_data}), 200
        
    except Exception as e:
        print(f"Comparison Error: {e}")
        return jsonify({"message": "Comparison failed", "error": str(e)}), 500

# -------- PHASE 5: ADVANCED FEATURES & TECHNICALS --------

@app.route("/api/alerts", methods=["GET", "POST"])
@jwt_required()
def handle_alerts():
    user_id = int(get_jwt_identity())
    conn = get_db()
    cur = conn.cursor(dictionary=True)
    
    if request.method == "GET":
        try:
            cur.execute("SELECT * FROM price_alerts WHERE user_id = %s", (user_id,))
            alerts = cur.fetchall()
            return jsonify(alerts), 200
        except Exception as e:
            return jsonify({"message": "Error fetching alerts"}), 500
        finally:
            cur.close()
            conn.close()
            
    elif request.method == "POST":
        data = request.get_json()
        symbol = data.get("symbol")
        target_price = data.get("target_price")
        condition = data.get("condition") # 'ABOVE' or 'BELOW'
        
        if not all([symbol, target_price, condition]):
            return jsonify({"message": "Missing alert parameters"}), 400
            
        try:
            cur.execute(
                "INSERT INTO price_alerts (user_id, symbol, target_price, `condition`) VALUES (%s, %s, %s, %s)",
                (user_id, symbol.upper(), target_price, condition.upper())
            )
            conn.commit()
            return jsonify({"message": "Alert created successfully"}), 201
        except Exception as e:
            return jsonify({"message": "Error creating alert"}), 500
        finally:
            cur.close()
            conn.close()

@app.route("/api/alerts/<int:alert_id>", methods=["DELETE"])
@jwt_required()
def delete_alert(alert_id):
    user_id = int(get_jwt_identity())
    conn = get_db()
    cur = conn.cursor()
    try:
        cur.execute("DELETE FROM price_alerts WHERE id = %s AND user_id = %s", (alert_id, user_id))
        conn.commit()
        return jsonify({"message": "Alert deleted"}), 200
    except Exception as e:
        return jsonify({"message": "Error deleting alert"}), 500
    finally:
        cur.close()
        conn.close()

@app.route("/api/notifications", methods=["GET"])
@jwt_required()
def get_notifications():
    user_id = int(get_jwt_identity())
    conn = get_db()
    cur = conn.cursor(dictionary=True)
    try:
        cur.execute("SELECT * FROM notifications WHERE user_id = %s ORDER BY created_at DESC", (user_id,))
        notifications = cur.fetchall()
        
        for n in notifications:
            if isinstance(n.get("created_at"), (dt.date, dt.datetime)):
                n["created_at"] = n["created_at"].strftime("%Y-%m-%d %H:%M:%S")
                
        return jsonify({"notifications": notifications}), 200
    except Exception as e:
        return jsonify({"message": "Error fetching notifications"}), 500
    finally:
        cur.close()
        conn.close()

@app.route("/api/notifications/read", methods=["POST"])
@jwt_required()
def mark_notifications_read():
    user_id = int(get_jwt_identity())
    data = request.get_json() or {}
    notification_id = data.get("id")
    
    conn = get_db()
    cur = conn.cursor()
    try:
        if notification_id:
            cur.execute("UPDATE notifications SET is_read = TRUE WHERE id = %s AND user_id = %s", (notification_id, user_id))
        else:
            cur.execute("UPDATE notifications SET is_read = TRUE WHERE user_id = %s AND is_read = FALSE", (user_id,))
        conn.commit()
        return jsonify({"message": "Marked as read"}), 200
    except Exception as e:
        return jsonify({"message": "Error marking notifications"}), 500
    finally:
        cur.close()
        conn.close()

@app.route("/api/stocks/<symbol>/indicators", methods=["GET"])
@jwt_required()
def get_indicators(symbol):
    try:
        import numpy as np
        df = get_history(symbol, "6mo")
        if df.empty:
            return jsonify({"message": "No data for indicators"}), 404
            
        # RSI 14
        delta = df['close'].diff()
        gain = (delta.where(delta > 0, 0)).rolling(window=14).mean()
        loss = (-delta.where(delta < 0, 0)).rolling(window=14).mean()
        rs = gain / loss
        df['rsi'] = 100 - (100 / (1 + rs))
        
        # MACD (12, 26, 9)
        exp1 = df['close'].ewm(span=12, adjust=False).mean()
        exp2 = df['close'].ewm(span=26, adjust=False).mean()
        df['macd'] = exp1 - exp2
        df['signal_line'] = df['macd'].ewm(span=9, adjust=False).mean()
        
        # Bollinger Bands (20, 2)
        df['ma20'] = df['close'].rolling(window=20).mean()
        df['std20'] = df['close'].rolling(window=20).std()
        df['upper_bb'] = df['ma20'] + (df['std20'] * 2)
        df['lower_bb'] = df['ma20'] - (df['std20'] * 2)
        
        # Clean for JSON
        df = df.replace([np.inf, -np.inf], np.nan).fillna(0)
        
        result = {
            "dates": [d.strftime("%Y-%m-%d") if isinstance(d, (dt.date, dt.datetime)) else str(d)[:10] for d in df['date']],
            "rsi": df['rsi'].tolist(),
            "macd": df['macd'].tolist(),
            "macd_signal": df['signal_line'].tolist(),
            "upper_bb": df['upper_bb'].tolist(),
            "lower_bb": df['lower_bb'].tolist(),
            "ma20": df['ma20'].tolist()
        }
        return jsonify(result), 200
    except Exception as e:
        print(f"Indicator Error: {e}")
        return jsonify({"message": "Failed to compute indicators"}), 500

@app.route("/api/stocks/<symbol>/fundamentals", methods=["GET"])
@jwt_required()
def get_fundamentals(symbol):
    try:
        ticker = yf.Ticker(symbol)
        info = ticker.info
        
        fundamentals = {
            "symbol": symbol,
            "market_cap": info.get("marketCap"),
            "pe_ratio": info.get("trailingPE"),
            "forward_pe": info.get("forwardPE"),
            "eps": info.get("trailingEps"),
            "dividend_yield": info.get("dividendYield", 0) * 100 if info.get("dividendYield") else 0,
            "beta": info.get("beta"),
            "52w_high": info.get("fiftyTwoWeekHigh"),
            "52w_low": info.get("fiftyTwoWeekLow"),
            "volume": info.get("volume"),
            "avg_volume": info.get("averageVolume"),
            "profit_margins": info.get("profitMargins", 0) * 100 if info.get("profitMargins") else 0,
            "revenue": info.get("totalRevenue")
        }
        return jsonify(fundamentals), 200
    except Exception as e:
        return jsonify({"message": "Fundamentals fetch failed"}), 500

@app.route("/api/ai/chat", methods=["POST"])
@jwt_required()
def ai_chat():
    data = request.get_json()
    query = data.get("query", "")
    user_id = int(get_jwt_identity())
    
    if not query:
        return jsonify({"response": "Please ask me something!"}), 400
        
    api_key = os.getenv("GEMINI_API_KEY")
    
    # Fallback/Mock Response if no API key
    if not api_key:
        responses = {
            "hello": "Hello! I am your AI Market Assistant. How can I help you today?",
            "how are you": "I'm performing at peak efficiency! Analyzing markets 24/7.",
            "help": "I can help you analyze stocks, explain financial terms, or review your portfolio.",
            "portfolio": "You can view your asset allocation and P/L in the Portfolio tab. Diversity is key to long-term success.",
            "aapl": "Apple Inc. (AAPL) is a tech giant. Its recent performance shows strong services growth.",
            "tsla": "Tesla (TSLA) is high volatility. Watch for EV adoption rates and regulatory credits.",
            "btc": "Bitcoin (BTC) is digital gold. It has high volatility but high potential returns.",
            "market": "Markets are dynamic. Always consider both technicals like RSI and fundamentals like P/E ratios."
        }
        
        # Simple keyword matching for mock
        q_lower = query.lower()
        for key in responses:
            if key in q_lower:
                return jsonify({"response": responses[key] + " (Note: This is a demo response as no Gemini API key is configured.)"}), 200
                
        return jsonify({"response": "That's an interesting question! As an AI assistant, I recommend looking at both price trends and company fundamentals before making any decision. (Demo Mode)"}), 200

    # Real Gemini API Call (Using requests for simplicity if SDK not installed)
    try:
        import requests as py_req
        url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key={api_key}"
        payload = {
            "contents": [{
                "parts": [{
                    "text": f"You are a helpful stock market assistant for the 'Stock Price Prediction System'. Provide simple, easy-to-understand insights. Avoid heavy technical jargon. If analyzing a stock, use clear sections like 'Status', 'Key Levels', and 'Outlook'. Keep it concise. User query: {query}"
                }]
            }]
        }
        res = py_req.post(url, json=payload)
        res_data = res.json()
        
        if res.status_code != 200:
            print(f"Gemini API Error (Status {res.status_code}): {res_data}")
            return jsonify({"response": "I'm having trouble connecting to my AI backend. This usually happens if the API key is invalid or quota is exceeded."}), 500

        if 'candidates' in res_data and len(res_data['candidates']) > 0:
            ai_text = res_data['candidates'][0]['content']['parts'][0]['text']
            return jsonify({"response": ai_text}), 200
        else:
            print(f"Gemini API Unexpected Response: {res_data}")
            return jsonify({"response": "I received an empty response from the AI. Please try again."}), 500

    except Exception as e:
        import traceback
        traceback.print_exc()
        print(f"Internal Gemini Integration Error: {e}")
        return jsonify({"response": "Sorry, I encountered an internal error processing your request."}), 500

if __name__ == "__main__":
    # In production, debug should be False. 
    # use_reloader=False prevents TensorFlow threading issues.
    app.run(host="0.0.0.0", port=5501, debug=False, use_reloader=False)
