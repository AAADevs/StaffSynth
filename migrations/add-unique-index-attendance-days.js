const { MongoClient } = require('mongodb');

async function addUniqueIndex() {
  const uri = process.env.MONGO_URI;
  const client = new MongoClient(uri);

  try {
    await client.connect();
    const database = client.db('your_database_name');
    const collection = database.collection('attendance_days');

    await collection.createIndex(
      { employeeId: 1, dateKey: 1 },
      { unique: true }
    );

    console.log('Unique index on { employeeId: 1, dateKey: 1 } created successfully.');
  } catch (error) {
    console.error('Error creating unique index:', error);
  } finally {
    await client.close();
  }
}

addUniqueIndex();