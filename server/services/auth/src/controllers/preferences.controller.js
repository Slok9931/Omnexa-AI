import { notFound } from '../../../../shared/errors.js';

const DEFAULTS = { customInstructions: '', defaultAgent: 'auto', webContext: true };

export const createPreferencesController = ({ User }) => ({
  get: async (req, res) => {
    const user = await User.findById(req.userId).select('preferences').lean();
    if (!user) throw notFound('User not found');
    return res.json({ ...DEFAULTS, ...user.preferences });
  },

  update: async (req, res) => {
    const updates = Object.fromEntries(
      Object.entries(req.valid.body).map(([key, value]) => [`preferences.${key}`, value]),
    );
    const user = await User.findByIdAndUpdate(
      req.userId,
      { $set: updates },
      { returnDocument: 'after', runValidators: true },
    )
      .select('preferences')
      .lean();
    if (!user) throw notFound('User not found');
    return res.json({ ...DEFAULTS, ...user.preferences });
  },
});
