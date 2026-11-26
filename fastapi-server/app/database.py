import os

from urllib.parse import quote_plus

from pymongo import MongoClient

username = os.environ["MONGO_USERNAME"]
password = os.environ["MONGO_PASSWORD"]
cluster = os.environ["MONGO_CLUSTER"]

db_name = os.environ.get("MONGO_DB_NAME", "tornado_game")

MONGO_URI = f"mongodb+srv://{quote_plus(username)}:{quote_plus(password)}@{cluster}/"

client = MongoClient(MONGO_URI)

db = client[db_name]

players_collection = db["players"]


def ensure_indexes():
    try:
        players_collection.create_index("userId", unique=True)
    except Exception as exc:
        print(f"[WARNING] Could not connect to MongoDB to ensure indexes: {exc}")