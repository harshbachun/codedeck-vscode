# Long file for the design studio: a term's worth of small lab programs in one place.
# Every section has a function, a loop and a short report, like a real lab sheet.

course_name = "Introduction to Computing"
pass_mark = 50
report = []

# ---------------------------------------------------------------- lab 1: temperature
def total_temperature_1(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_temperature_1(values):
    if len(values) == 0:
        return 0
    return total_temperature_1(values) / len(values)

def label_temperature_1(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_temperature_1 = [41, 56, 63, 72, 49]
avg_temperature_1 = average_temperature_1(data_temperature_1)
report.append("temperature_1: " + str(round(avg_temperature_1, 1)) + " " + label_temperature_1(avg_temperature_1))

# ---------------------------------------------------------------- lab 2: shopping
def total_shopping_2(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_shopping_2(values):
    if len(values) == 0:
        return 0
    return total_shopping_2(values) / len(values)

def label_shopping_2(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_shopping_2 = [42, 57, 64, 73, 50]
avg_shopping_2 = average_shopping_2(data_shopping_2)
report.append("shopping_2: " + str(round(avg_shopping_2, 1)) + " " + label_shopping_2(avg_shopping_2))

# ---------------------------------------------------------------- lab 3: distance
def total_distance_3(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_distance_3(values):
    if len(values) == 0:
        return 0
    return total_distance_3(values) / len(values)

def label_distance_3(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_distance_3 = [43, 58, 65, 74, 51]
avg_distance_3 = average_distance_3(data_distance_3)
report.append("distance_3: " + str(round(avg_distance_3, 1)) + " " + label_distance_3(avg_distance_3))

# ---------------------------------------------------------------- lab 4: scores
def total_scores_4(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_scores_4(values):
    if len(values) == 0:
        return 0
    return total_scores_4(values) / len(values)

def label_scores_4(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_scores_4 = [44, 59, 66, 75, 52]
avg_scores_4 = average_scores_4(data_scores_4)
report.append("scores_4: " + str(round(avg_scores_4, 1)) + " " + label_scores_4(avg_scores_4))

# ---------------------------------------------------------------- lab 5: water
def total_water_5(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_water_5(values):
    if len(values) == 0:
        return 0
    return total_water_5(values) / len(values)

def label_water_5(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_water_5 = [45, 60, 67, 76, 53]
avg_water_5 = average_water_5(data_water_5)
report.append("water_5: " + str(round(avg_water_5, 1)) + " " + label_water_5(avg_water_5))

# ---------------------------------------------------------------- lab 6: steps
def total_steps_6(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_steps_6(values):
    if len(values) == 0:
        return 0
    return total_steps_6(values) / len(values)

def label_steps_6(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_steps_6 = [46, 61, 68, 77, 54]
avg_steps_6 = average_steps_6(data_steps_6)
report.append("steps_6: " + str(round(avg_steps_6, 1)) + " " + label_steps_6(avg_steps_6))

# ---------------------------------------------------------------- lab 7: savings
def total_savings_7(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_savings_7(values):
    if len(values) == 0:
        return 0
    return total_savings_7(values) / len(values)

def label_savings_7(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_savings_7 = [47, 62, 69, 78, 55]
avg_savings_7 = average_savings_7(data_savings_7)
report.append("savings_7: " + str(round(avg_savings_7, 1)) + " " + label_savings_7(avg_savings_7))

# ---------------------------------------------------------------- lab 8: grades
def total_grades_8(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_grades_8(values):
    if len(values) == 0:
        return 0
    return total_grades_8(values) / len(values)

def label_grades_8(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_grades_8 = [48, 63, 70, 79, 56]
avg_grades_8 = average_grades_8(data_grades_8)
report.append("grades_8: " + str(round(avg_grades_8, 1)) + " " + label_grades_8(avg_grades_8))

# ---------------------------------------------------------------- lab 9: queue
def total_queue_9(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_queue_9(values):
    if len(values) == 0:
        return 0
    return total_queue_9(values) / len(values)

def label_queue_9(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_queue_9 = [49, 64, 71, 80, 57]
avg_queue_9 = average_queue_9(data_queue_9)
report.append("queue_9: " + str(round(avg_queue_9, 1)) + " " + label_queue_9(avg_queue_9))

# ---------------------------------------------------------------- lab 10: marks
def total_marks_10(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_marks_10(values):
    if len(values) == 0:
        return 0
    return total_marks_10(values) / len(values)

def label_marks_10(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_marks_10 = [50, 65, 72, 81, 58]
avg_marks_10 = average_marks_10(data_marks_10)
report.append("marks_10: " + str(round(avg_marks_10, 1)) + " " + label_marks_10(avg_marks_10))

# ---------------------------------------------------------------- lab 11: temperature
def total_temperature_11(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_temperature_11(values):
    if len(values) == 0:
        return 0
    return total_temperature_11(values) / len(values)

def label_temperature_11(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_temperature_11 = [51, 66, 73, 82, 59]
avg_temperature_11 = average_temperature_11(data_temperature_11)
report.append("temperature_11: " + str(round(avg_temperature_11, 1)) + " " + label_temperature_11(avg_temperature_11))

# ---------------------------------------------------------------- lab 12: shopping
def total_shopping_12(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_shopping_12(values):
    if len(values) == 0:
        return 0
    return total_shopping_12(values) / len(values)

def label_shopping_12(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_shopping_12 = [52, 67, 74, 83, 60]
avg_shopping_12 = average_shopping_12(data_shopping_12)
report.append("shopping_12: " + str(round(avg_shopping_12, 1)) + " " + label_shopping_12(avg_shopping_12))

# ---------------------------------------------------------------- lab 13: distance
def total_distance_13(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_distance_13(values):
    if len(values) == 0:
        return 0
    return total_distance_13(values) / len(values)

def label_distance_13(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_distance_13 = [53, 68, 75, 84, 61]
avg_distance_13 = average_distance_13(data_distance_13)
report.append("distance_13: " + str(round(avg_distance_13, 1)) + " " + label_distance_13(avg_distance_13))

# ---------------------------------------------------------------- lab 14: scores
def total_scores_14(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_scores_14(values):
    if len(values) == 0:
        return 0
    return total_scores_14(values) / len(values)

def label_scores_14(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_scores_14 = [54, 69, 76, 85, 62]
avg_scores_14 = average_scores_14(data_scores_14)
report.append("scores_14: " + str(round(avg_scores_14, 1)) + " " + label_scores_14(avg_scores_14))

# ---------------------------------------------------------------- lab 15: water
def total_water_15(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_water_15(values):
    if len(values) == 0:
        return 0
    return total_water_15(values) / len(values)

def label_water_15(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_water_15 = [55, 70, 77, 71, 63]
avg_water_15 = average_water_15(data_water_15)
report.append("water_15: " + str(round(avg_water_15, 1)) + " " + label_water_15(avg_water_15))

# ---------------------------------------------------------------- lab 16: steps
def total_steps_16(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_steps_16(values):
    if len(values) == 0:
        return 0
    return total_steps_16(values) / len(values)

def label_steps_16(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_steps_16 = [56, 71, 78, 72, 64]
avg_steps_16 = average_steps_16(data_steps_16)
report.append("steps_16: " + str(round(avg_steps_16, 1)) + " " + label_steps_16(avg_steps_16))

# ---------------------------------------------------------------- lab 17: savings
def total_savings_17(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_savings_17(values):
    if len(values) == 0:
        return 0
    return total_savings_17(values) / len(values)

def label_savings_17(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_savings_17 = [57, 72, 79, 73, 65]
avg_savings_17 = average_savings_17(data_savings_17)
report.append("savings_17: " + str(round(avg_savings_17, 1)) + " " + label_savings_17(avg_savings_17))

# ---------------------------------------------------------------- lab 18: grades
def total_grades_18(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_grades_18(values):
    if len(values) == 0:
        return 0
    return total_grades_18(values) / len(values)

def label_grades_18(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_grades_18 = [58, 73, 80, 74, 66]
avg_grades_18 = average_grades_18(data_grades_18)
report.append("grades_18: " + str(round(avg_grades_18, 1)) + " " + label_grades_18(avg_grades_18))

# ---------------------------------------------------------------- lab 19: queue
def total_queue_19(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_queue_19(values):
    if len(values) == 0:
        return 0
    return total_queue_19(values) / len(values)

def label_queue_19(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_queue_19 = [59, 74, 81, 75, 67]
avg_queue_19 = average_queue_19(data_queue_19)
report.append("queue_19: " + str(round(avg_queue_19, 1)) + " " + label_queue_19(avg_queue_19))

# ---------------------------------------------------------------- lab 20: marks
def total_marks_20(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_marks_20(values):
    if len(values) == 0:
        return 0
    return total_marks_20(values) / len(values)

def label_marks_20(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_marks_20 = [60, 55, 82, 76, 68]
avg_marks_20 = average_marks_20(data_marks_20)
report.append("marks_20: " + str(round(avg_marks_20, 1)) + " " + label_marks_20(avg_marks_20))

# ---------------------------------------------------------------- lab 21: temperature
def total_temperature_21(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_temperature_21(values):
    if len(values) == 0:
        return 0
    return total_temperature_21(values) / len(values)

def label_temperature_21(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_temperature_21 = [61, 56, 83, 77, 69]
avg_temperature_21 = average_temperature_21(data_temperature_21)
report.append("temperature_21: " + str(round(avg_temperature_21, 1)) + " " + label_temperature_21(avg_temperature_21))

# ---------------------------------------------------------------- lab 22: shopping
def total_shopping_22(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_shopping_22(values):
    if len(values) == 0:
        return 0
    return total_shopping_22(values) / len(values)

def label_shopping_22(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_shopping_22 = [62, 57, 84, 78, 70]
avg_shopping_22 = average_shopping_22(data_shopping_22)
report.append("shopping_22: " + str(round(avg_shopping_22, 1)) + " " + label_shopping_22(avg_shopping_22))

# ---------------------------------------------------------------- lab 23: distance
def total_distance_23(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_distance_23(values):
    if len(values) == 0:
        return 0
    return total_distance_23(values) / len(values)

def label_distance_23(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_distance_23 = [63, 58, 85, 79, 71]
avg_distance_23 = average_distance_23(data_distance_23)
report.append("distance_23: " + str(round(avg_distance_23, 1)) + " " + label_distance_23(avg_distance_23))

# ---------------------------------------------------------------- lab 24: scores
def total_scores_24(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_scores_24(values):
    if len(values) == 0:
        return 0
    return total_scores_24(values) / len(values)

def label_scores_24(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_scores_24 = [64, 59, 86, 80, 72]
avg_scores_24 = average_scores_24(data_scores_24)
report.append("scores_24: " + str(round(avg_scores_24, 1)) + " " + label_scores_24(avg_scores_24))

# ---------------------------------------------------------------- lab 25: water
def total_water_25(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_water_25(values):
    if len(values) == 0:
        return 0
    return total_water_25(values) / len(values)

def label_water_25(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_water_25 = [65, 60, 62, 81, 73]
avg_water_25 = average_water_25(data_water_25)
report.append("water_25: " + str(round(avg_water_25, 1)) + " " + label_water_25(avg_water_25))

# ---------------------------------------------------------------- lab 26: steps
def total_steps_26(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_steps_26(values):
    if len(values) == 0:
        return 0
    return total_steps_26(values) / len(values)

def label_steps_26(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_steps_26 = [66, 61, 63, 82, 74]
avg_steps_26 = average_steps_26(data_steps_26)
report.append("steps_26: " + str(round(avg_steps_26, 1)) + " " + label_steps_26(avg_steps_26))

# ---------------------------------------------------------------- lab 27: savings
def total_savings_27(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_savings_27(values):
    if len(values) == 0:
        return 0
    return total_savings_27(values) / len(values)

def label_savings_27(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_savings_27 = [67, 62, 64, 83, 75]
avg_savings_27 = average_savings_27(data_savings_27)
report.append("savings_27: " + str(round(avg_savings_27, 1)) + " " + label_savings_27(avg_savings_27))

# ---------------------------------------------------------------- lab 28: grades
def total_grades_28(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_grades_28(values):
    if len(values) == 0:
        return 0
    return total_grades_28(values) / len(values)

def label_grades_28(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_grades_28 = [68, 63, 65, 84, 76]
avg_grades_28 = average_grades_28(data_grades_28)
report.append("grades_28: " + str(round(avg_grades_28, 1)) + " " + label_grades_28(avg_grades_28))

# ---------------------------------------------------------------- lab 29: queue
def total_queue_29(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_queue_29(values):
    if len(values) == 0:
        return 0
    return total_queue_29(values) / len(values)

def label_queue_29(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_queue_29 = [69, 64, 66, 85, 77]
avg_queue_29 = average_queue_29(data_queue_29)
report.append("queue_29: " + str(round(avg_queue_29, 1)) + " " + label_queue_29(avg_queue_29))

# ---------------------------------------------------------------- lab 30: marks
def total_marks_30(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_marks_30(values):
    if len(values) == 0:
        return 0
    return total_marks_30(values) / len(values)

def label_marks_30(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_marks_30 = [40, 65, 67, 71, 78]
avg_marks_30 = average_marks_30(data_marks_30)
report.append("marks_30: " + str(round(avg_marks_30, 1)) + " " + label_marks_30(avg_marks_30))

# ---------------------------------------------------------------- lab 31: temperature
def total_temperature_31(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_temperature_31(values):
    if len(values) == 0:
        return 0
    return total_temperature_31(values) / len(values)

def label_temperature_31(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_temperature_31 = [41, 66, 68, 72, 79]
avg_temperature_31 = average_temperature_31(data_temperature_31)
report.append("temperature_31: " + str(round(avg_temperature_31, 1)) + " " + label_temperature_31(avg_temperature_31))

# ---------------------------------------------------------------- lab 32: shopping
def total_shopping_32(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_shopping_32(values):
    if len(values) == 0:
        return 0
    return total_shopping_32(values) / len(values)

def label_shopping_32(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_shopping_32 = [42, 67, 69, 73, 80]
avg_shopping_32 = average_shopping_32(data_shopping_32)
report.append("shopping_32: " + str(round(avg_shopping_32, 1)) + " " + label_shopping_32(avg_shopping_32))

# ---------------------------------------------------------------- lab 33: distance
def total_distance_33(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_distance_33(values):
    if len(values) == 0:
        return 0
    return total_distance_33(values) / len(values)

def label_distance_33(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_distance_33 = [43, 68, 70, 74, 81]
avg_distance_33 = average_distance_33(data_distance_33)
report.append("distance_33: " + str(round(avg_distance_33, 1)) + " " + label_distance_33(avg_distance_33))

# ---------------------------------------------------------------- lab 34: scores
def total_scores_34(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_scores_34(values):
    if len(values) == 0:
        return 0
    return total_scores_34(values) / len(values)

def label_scores_34(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_scores_34 = [44, 69, 71, 75, 82]
avg_scores_34 = average_scores_34(data_scores_34)
report.append("scores_34: " + str(round(avg_scores_34, 1)) + " " + label_scores_34(avg_scores_34))

# ---------------------------------------------------------------- lab 35: water
def total_water_35(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_water_35(values):
    if len(values) == 0:
        return 0
    return total_water_35(values) / len(values)

def label_water_35(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_water_35 = [45, 70, 72, 76, 83]
avg_water_35 = average_water_35(data_water_35)
report.append("water_35: " + str(round(avg_water_35, 1)) + " " + label_water_35(avg_water_35))

# ---------------------------------------------------------------- lab 36: steps
def total_steps_36(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_steps_36(values):
    if len(values) == 0:
        return 0
    return total_steps_36(values) / len(values)

def label_steps_36(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_steps_36 = [46, 71, 73, 77, 84]
avg_steps_36 = average_steps_36(data_steps_36)
report.append("steps_36: " + str(round(avg_steps_36, 1)) + " " + label_steps_36(avg_steps_36))

# ---------------------------------------------------------------- lab 37: savings
def total_savings_37(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_savings_37(values):
    if len(values) == 0:
        return 0
    return total_savings_37(values) / len(values)

def label_savings_37(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_savings_37 = [47, 72, 74, 78, 85]
avg_savings_37 = average_savings_37(data_savings_37)
report.append("savings_37: " + str(round(avg_savings_37, 1)) + " " + label_savings_37(avg_savings_37))

# ---------------------------------------------------------------- lab 38: grades
def total_grades_38(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_grades_38(values):
    if len(values) == 0:
        return 0
    return total_grades_38(values) / len(values)

def label_grades_38(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_grades_38 = [48, 73, 75, 79, 86]
avg_grades_38 = average_grades_38(data_grades_38)
report.append("grades_38: " + str(round(avg_grades_38, 1)) + " " + label_grades_38(avg_grades_38))

# ---------------------------------------------------------------- lab 39: queue
def total_queue_39(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_queue_39(values):
    if len(values) == 0:
        return 0
    return total_queue_39(values) / len(values)

def label_queue_39(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_queue_39 = [49, 74, 76, 80, 87]
avg_queue_39 = average_queue_39(data_queue_39)
report.append("queue_39: " + str(round(avg_queue_39, 1)) + " " + label_queue_39(avg_queue_39))

# ---------------------------------------------------------------- lab 40: marks
def total_marks_40(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_marks_40(values):
    if len(values) == 0:
        return 0
    return total_marks_40(values) / len(values)

def label_marks_40(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_marks_40 = [50, 55, 77, 81, 48]
avg_marks_40 = average_marks_40(data_marks_40)
report.append("marks_40: " + str(round(avg_marks_40, 1)) + " " + label_marks_40(avg_marks_40))

# ---------------------------------------------------------------- lab 41: temperature
def total_temperature_41(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_temperature_41(values):
    if len(values) == 0:
        return 0
    return total_temperature_41(values) / len(values)

def label_temperature_41(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_temperature_41 = [51, 56, 78, 82, 49]
avg_temperature_41 = average_temperature_41(data_temperature_41)
report.append("temperature_41: " + str(round(avg_temperature_41, 1)) + " " + label_temperature_41(avg_temperature_41))

# ---------------------------------------------------------------- lab 42: shopping
def total_shopping_42(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_shopping_42(values):
    if len(values) == 0:
        return 0
    return total_shopping_42(values) / len(values)

def label_shopping_42(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_shopping_42 = [52, 57, 79, 83, 50]
avg_shopping_42 = average_shopping_42(data_shopping_42)
report.append("shopping_42: " + str(round(avg_shopping_42, 1)) + " " + label_shopping_42(avg_shopping_42))

# ---------------------------------------------------------------- lab 43: distance
def total_distance_43(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_distance_43(values):
    if len(values) == 0:
        return 0
    return total_distance_43(values) / len(values)

def label_distance_43(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_distance_43 = [53, 58, 80, 84, 51]
avg_distance_43 = average_distance_43(data_distance_43)
report.append("distance_43: " + str(round(avg_distance_43, 1)) + " " + label_distance_43(avg_distance_43))

# ---------------------------------------------------------------- lab 44: scores
def total_scores_44(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_scores_44(values):
    if len(values) == 0:
        return 0
    return total_scores_44(values) / len(values)

def label_scores_44(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_scores_44 = [54, 59, 81, 85, 52]
avg_scores_44 = average_scores_44(data_scores_44)
report.append("scores_44: " + str(round(avg_scores_44, 1)) + " " + label_scores_44(avg_scores_44))

# ---------------------------------------------------------------- lab 45: water
def total_water_45(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_water_45(values):
    if len(values) == 0:
        return 0
    return total_water_45(values) / len(values)

def label_water_45(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_water_45 = [55, 60, 82, 71, 53]
avg_water_45 = average_water_45(data_water_45)
report.append("water_45: " + str(round(avg_water_45, 1)) + " " + label_water_45(avg_water_45))

# ---------------------------------------------------------------- lab 46: steps
def total_steps_46(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_steps_46(values):
    if len(values) == 0:
        return 0
    return total_steps_46(values) / len(values)

def label_steps_46(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_steps_46 = [56, 61, 83, 72, 54]
avg_steps_46 = average_steps_46(data_steps_46)
report.append("steps_46: " + str(round(avg_steps_46, 1)) + " " + label_steps_46(avg_steps_46))

# ---------------------------------------------------------------- lab 47: savings
def total_savings_47(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_savings_47(values):
    if len(values) == 0:
        return 0
    return total_savings_47(values) / len(values)

def label_savings_47(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_savings_47 = [57, 62, 84, 73, 55]
avg_savings_47 = average_savings_47(data_savings_47)
report.append("savings_47: " + str(round(avg_savings_47, 1)) + " " + label_savings_47(avg_savings_47))

# ---------------------------------------------------------------- lab 48: grades
def total_grades_48(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_grades_48(values):
    if len(values) == 0:
        return 0
    return total_grades_48(values) / len(values)

def label_grades_48(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_grades_48 = [58, 63, 85, 74, 56]
avg_grades_48 = average_grades_48(data_grades_48)
report.append("grades_48: " + str(round(avg_grades_48, 1)) + " " + label_grades_48(avg_grades_48))

# ---------------------------------------------------------------- lab 49: queue
def total_queue_49(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_queue_49(values):
    if len(values) == 0:
        return 0
    return total_queue_49(values) / len(values)

def label_queue_49(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_queue_49 = [59, 64, 86, 75, 57]
avg_queue_49 = average_queue_49(data_queue_49)
report.append("queue_49: " + str(round(avg_queue_49, 1)) + " " + label_queue_49(avg_queue_49))

# ---------------------------------------------------------------- lab 50: marks
def total_marks_50(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_marks_50(values):
    if len(values) == 0:
        return 0
    return total_marks_50(values) / len(values)

def label_marks_50(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_marks_50 = [60, 65, 62, 76, 58]
avg_marks_50 = average_marks_50(data_marks_50)
report.append("marks_50: " + str(round(avg_marks_50, 1)) + " " + label_marks_50(avg_marks_50))

# ---------------------------------------------------------------- lab 51: temperature
def total_temperature_51(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_temperature_51(values):
    if len(values) == 0:
        return 0
    return total_temperature_51(values) / len(values)

def label_temperature_51(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_temperature_51 = [61, 66, 63, 77, 59]
avg_temperature_51 = average_temperature_51(data_temperature_51)
report.append("temperature_51: " + str(round(avg_temperature_51, 1)) + " " + label_temperature_51(avg_temperature_51))

# ---------------------------------------------------------------- lab 52: shopping
def total_shopping_52(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_shopping_52(values):
    if len(values) == 0:
        return 0
    return total_shopping_52(values) / len(values)

def label_shopping_52(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_shopping_52 = [62, 67, 64, 78, 60]
avg_shopping_52 = average_shopping_52(data_shopping_52)
report.append("shopping_52: " + str(round(avg_shopping_52, 1)) + " " + label_shopping_52(avg_shopping_52))

# ---------------------------------------------------------------- lab 53: distance
def total_distance_53(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_distance_53(values):
    if len(values) == 0:
        return 0
    return total_distance_53(values) / len(values)

def label_distance_53(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_distance_53 = [63, 68, 65, 79, 61]
avg_distance_53 = average_distance_53(data_distance_53)
report.append("distance_53: " + str(round(avg_distance_53, 1)) + " " + label_distance_53(avg_distance_53))

# ---------------------------------------------------------------- lab 54: scores
def total_scores_54(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_scores_54(values):
    if len(values) == 0:
        return 0
    return total_scores_54(values) / len(values)

def label_scores_54(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_scores_54 = [64, 69, 66, 80, 62]
avg_scores_54 = average_scores_54(data_scores_54)
report.append("scores_54: " + str(round(avg_scores_54, 1)) + " " + label_scores_54(avg_scores_54))

# ---------------------------------------------------------------- lab 55: water
def total_water_55(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_water_55(values):
    if len(values) == 0:
        return 0
    return total_water_55(values) / len(values)

def label_water_55(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_water_55 = [65, 70, 67, 81, 63]
avg_water_55 = average_water_55(data_water_55)
report.append("water_55: " + str(round(avg_water_55, 1)) + " " + label_water_55(avg_water_55))

# ---------------------------------------------------------------- lab 56: steps
def total_steps_56(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_steps_56(values):
    if len(values) == 0:
        return 0
    return total_steps_56(values) / len(values)

def label_steps_56(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_steps_56 = [66, 71, 68, 82, 64]
avg_steps_56 = average_steps_56(data_steps_56)
report.append("steps_56: " + str(round(avg_steps_56, 1)) + " " + label_steps_56(avg_steps_56))

# ---------------------------------------------------------------- lab 57: savings
def total_savings_57(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_savings_57(values):
    if len(values) == 0:
        return 0
    return total_savings_57(values) / len(values)

def label_savings_57(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_savings_57 = [67, 72, 69, 83, 65]
avg_savings_57 = average_savings_57(data_savings_57)
report.append("savings_57: " + str(round(avg_savings_57, 1)) + " " + label_savings_57(avg_savings_57))

# ---------------------------------------------------------------- lab 58: grades
def total_grades_58(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_grades_58(values):
    if len(values) == 0:
        return 0
    return total_grades_58(values) / len(values)

def label_grades_58(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_grades_58 = [68, 73, 70, 84, 66]
avg_grades_58 = average_grades_58(data_grades_58)
report.append("grades_58: " + str(round(avg_grades_58, 1)) + " " + label_grades_58(avg_grades_58))

# ---------------------------------------------------------------- lab 59: queue
def total_queue_59(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_queue_59(values):
    if len(values) == 0:
        return 0
    return total_queue_59(values) / len(values)

def label_queue_59(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_queue_59 = [69, 74, 71, 85, 67]
avg_queue_59 = average_queue_59(data_queue_59)
report.append("queue_59: " + str(round(avg_queue_59, 1)) + " " + label_queue_59(avg_queue_59))

# ---------------------------------------------------------------- lab 60: marks
def total_marks_60(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_marks_60(values):
    if len(values) == 0:
        return 0
    return total_marks_60(values) / len(values)

def label_marks_60(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_marks_60 = [40, 55, 72, 71, 68]
avg_marks_60 = average_marks_60(data_marks_60)
report.append("marks_60: " + str(round(avg_marks_60, 1)) + " " + label_marks_60(avg_marks_60))

# ---------------------------------------------------------------- lab 61: temperature
def total_temperature_61(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_temperature_61(values):
    if len(values) == 0:
        return 0
    return total_temperature_61(values) / len(values)

def label_temperature_61(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_temperature_61 = [41, 56, 73, 72, 69]
avg_temperature_61 = average_temperature_61(data_temperature_61)
report.append("temperature_61: " + str(round(avg_temperature_61, 1)) + " " + label_temperature_61(avg_temperature_61))

# ---------------------------------------------------------------- lab 62: shopping
def total_shopping_62(values):
    total = 0
    for v in values:
        total = total + v
    return total

def average_shopping_62(values):
    if len(values) == 0:
        return 0
    return total_shopping_62(values) / len(values)

def label_shopping_62(value):
    if value >= 70:
        return "high"
    elif value >= pass_mark:
        return "middle"
    else:
        return "low"

data_shopping_62 = [42, 57, 74, 73, 70]
avg_shopping_62 = average_shopping_62(data_shopping_62)
report.append("shopping_62: " + str(round(avg_shopping_62, 1)) + " " + label_shopping_62(avg_shopping_62))

# ---------------------------------------------------------------- summary
print(course_name)
count = 0
while count < len(report):
    print(report[count])
    count = count + 1
print("labs done:", len(report))
