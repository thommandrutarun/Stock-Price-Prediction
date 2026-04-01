import time
import mysql.connector
import yfinance as yf
from datetime import datetime
import os
from dotenv import load_dotenv

load_dotenv()

def get_db_connection():
    return mysql.connector.connect(
        host=os.getenv("DB_HOST", "localhost"),
        user=os.getenv("DB_USER", "root"),
        password=os.getenv("DB_PASSWORD", ""),
        database=os.getenv("DB_NAME", "stock_prediction")
    )

def check_alerts():
    print(f"[{datetime.now()}] Checking price alerts...")
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    
    try:
        # Get all active alerts
        cursor.execute("SELECT id, user_id, symbol, target_price, `condition` FROM price_alerts")
        alerts = cursor.fetchall()
        
        if not alerts:
            print("No active alerts to check.")
            return

        # Group alerts by symbol to minimize yfinance calls
        symbols = list(set(a['symbol'] for a in alerts))
        
        # Fetch current prices
        prices = {}
        for symbol in symbols:
            try:
                ticker = yf.Ticker(symbol)
                # Use fast_info if available or regular info
                price = ticker.fast_info['last_price'] if hasattr(ticker, 'fast_info') else ticker.info.get('regularMarketPrice')
                if price is None:
                    # Fallback to history last close
                    hist = ticker.history(period="1d")
                    if not hist.empty:
                        price = hist['Close'].iloc[-1]
                
                if price:
                    prices[symbol] = price
            except Exception as e:
                print(f"Error fetching price for {symbol}: {e}")

        # Check conditions
        for alert in alerts:
            symbol = alert['symbol']
            if symbol not in prices:
                continue
                
            current_price = prices[symbol]
            condition = alert['condition']
            target = float(alert['target_price'])
            
            triggered = False
            if condition == 'ABOVE' and current_price >= target:
                triggered = True
            elif condition == 'BELOW' and current_price <= target:
                triggered = True
                
            if triggered:
                print(f"🔔 ALERT TRIGGERED! ID: {alert['id']}, User: {alert['user_id']}, {symbol} is {condition} {target} (Current: {current_price:.2f})")
                
                # Insert into notifications table instead of email/push
                msg = f"Alert: {symbol} has gone {condition} your target price of {target}! Current price: {current_price:.2f}"
                cursor.execute(
                    "INSERT INTO notifications (user_id, message) VALUES (%s, %s)",
                    (alert['user_id'], msg)
                )
                
                # Delete the alert from the active list
                cursor.execute("DELETE FROM price_alerts WHERE id = %s", (alert['id'],))
                conn.commit()
                print(f"Alert {alert['id']} processed, notification sent, and removed.")

    except Exception as e:
        print(f"Error in alert worker: {e}")
    finally:
        cursor.close()
        conn.close()

if __name__ == "__main__":
    print("Price Alert Worker started. Press Ctrl+C to stop.")
    while True:
        try:
            check_alerts()
            # Check every 60 seconds
            time.sleep(60)
        except KeyboardInterrupt:
            print("Worker stopped.")
            break
        except Exception as e:
            print(f"Worker iteration failed: {e}")
            time.sleep(10)
