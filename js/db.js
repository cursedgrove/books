// Connection to the online database.
// This key is meant to be public. The database rules decide who can see what.
const db = supabase.createClient(
  "https://dchnkdtjxewqxgjqbzrm.supabase.co",
  "sb_publishable_djERlkrp85ZaD0TSWhGLBQ_zUGg1Oqn"
);
