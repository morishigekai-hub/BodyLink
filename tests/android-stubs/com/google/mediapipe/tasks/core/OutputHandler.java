package com.google.mediapipe.tasks.core; public interface OutputHandler { interface ResultListener<O, I> { void run(O result, I input); } }
