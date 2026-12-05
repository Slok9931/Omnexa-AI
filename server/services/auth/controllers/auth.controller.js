export const login = async (req, res) => {
  const { firebaseUid, email, name, avatar } = req.body;

  try {
    // Check if the user already exists in the database
    let user = await User.findOne({ firebaseUid });

    if (!user) {
      // If the user doesn't exist, create a new user
      user = new User({ firebaseUid, email, name, avatar });
      await user.save();
    }

    res.status(200).json({ message: 'User logged in successfully', user });
  } catch (error) {
    console.error('Error logging in user:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};