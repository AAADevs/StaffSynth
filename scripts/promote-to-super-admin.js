// Script to promote a user to Super Admin
// Usage: node scripts/promote-to-super-admin.js [user-email]

import mongoose from 'mongoose';
import dotenv from 'dotenv';

dotenv.config();

const UserSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  email: { type: String, required: true, unique: true },
  firstName: { type: String, required: true },
  lastName: { type: String, required: true },
  password: { type: String },
  profileImageUrl: { type: String },
  role: { type: String, default: "user" },
  employeeId: { type: Number },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
}, { collection: 'users' });

const UserModel = mongoose.model('User', UserSchema);

async function promoteToSuperAdmin() {
  try {
    // Connect to MongoDB
    const mongoUri = process.env.MONGODB_URI || process.env.DATABASE_URL;
    if (!mongoUri) {
      console.error('ERROR: MONGODB_URI environment variable is not set!');
      process.exit(1);
    }
    await mongoose.connect(mongoUri);
    console.log('Connected to MongoDB');

    // Get user email from command line or use default
    const userEmail = process.argv[2] || 'local@example.com';
    
    // Find and update user
    const user = await UserModel.findOneAndUpdate(
      { email: userEmail },
      { 
        $set: { 
          role: 'super_admin',
          updatedAt: new Date()
        }
      },
      { new: true }
    );

    if (!user) {
      console.log(`User with email "${userEmail}" not found.`);
      console.log('Available users:');
      const allUsers = await UserModel.find({}, 'email firstName lastName role');
      allUsers.forEach(u => {
        console.log(`  - ${u.email} (${u.firstName} ${u.lastName}) - Role: ${u.role}`);
      });
      process.exit(1);
    }

    console.log(`\n✅ Successfully promoted user to Super Admin!`);
    console.log(`   Email: ${user.email}`);
    console.log(`   Name: ${user.firstName} ${user.lastName}`);
    console.log(`   Role: ${user.role}`);
    console.log(`\n   You can now access all admin features.\n`);

    await mongoose.disconnect();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

promoteToSuperAdmin();

